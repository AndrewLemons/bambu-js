import { filamentColorName, filamentName } from "../filaments";
import type { ModelInfo } from "../models";
import type {
	PrintReport,
	RawAmsUnit,
	RawAmsZone,
	RawExtruder,
	RawTray,
} from "./report";
import { trayBit, trayId, unpackTray } from "./trays";
import { bits, color, flag, list, num, str } from "./values";

export type AmsType =
	| "ams"
	| "ams_lite"
	| "ams_2_pro"
	| "ams_ht"
	/** The AMS built into the H3C. */
	| "ams_3h"
	/** The AMS built into the P3C. */
	| "ams_3p"
	| "unknown";

export interface TrayStatus {
	/**
	 * Tray id to pass to commands: `unit * 4 + slot` for four-slot units, the
	 * unit id for an AMS HT, and 247-255 for an external spool holder.
	 * `trayId()` lists the ranges used by the A2L, H3C, and P3C.
	 */
	id: number;
	/** AMS unit id, or `null` for an external spool. */
	unit: number | null;
	/** Slot within the unit, starting at 0. */
	slot: number;
	/** `true` when nothing is loaded. */
	empty: boolean;
	/** Material, e.g. `"PLA"`. */
	material: string | null;
	/** Color as `#RRGGBBAA`, or `null` when unknown. */
	color: string | null;
	/** Bambu Lab's name for the color, e.g. `"Jade White"`, for its own filament. */
	colorName: string | null;
	/** Every color of a multi-color filament, as `#RRGGBBAA`. */
	colors: string[];
	/** Brand or product name, e.g. `"PLA Basic"`. */
	name: string | null;
	/** Bambu filament preset id, e.g. `"GFA00"`. */
	filamentId: string | null;
	/** Remaining filament in percent, when the spool's RFID tag reports it. */
	remaining: number | null;
	/** Remaining filament in grams, estimated from {@link remaining} if needed. */
	remainingGrams: number | null;
	/** Net weight of a full spool in grams. */
	weight: number | null;
	/** Filament diameter in millimetres. */
	diameter: number | null;
	/** Recommended nozzle temperature range in °C. */
	nozzleTemperature: { min: number; max: number } | null;
	/** Recommended bed temperature in °C. */
	bedTemperature: number | null;
	/** Recommended drying temperature in °C and time in hours. */
	drying: { temperature: number; hours: number } | null;
	/** Pressure advance (K) in use for this filament. */
	pressureAdvance: number | null;
	/** Unique id of a Bambu Lab spool, read from its RFID tag. */
	spoolId: string | null;
}

/** Why an AMS can't start drying right now. */
export type DryingBlocker =
	| "printing"
	| "insufficient_power"
	| "ams_busy"
	| "filament_at_outlet"
	| "starting"
	| "not_in_2d_mode"
	| "already_drying"
	| "updating_firmware"
	| "power_adapter_needed"
	| "stopping"
	| "unload_filament_manually"
	| "unknown";

export interface DryingStatus {
	active: boolean;
	phase:
		| "off"
		| "checking"
		| "drying"
		| "cooling"
		| "stopping"
		| "error"
		| "unknown";
	remainingMinutes: number;
	/** The running program, on firmware that reports it. */
	temperature: number | null;
	/** Length of the running program in hours. */
	hours: number | null;
	/** What stops drying from starting now. Empty when nothing does. */
	blockedBy: DryingBlocker[];
}

/** One compartment of a built-in AMS (H3C and P3C). */
export interface AmsZoneStatus {
	id: number;
	/** Slots in this zone, starting at 0. */
	slots: number[];
	humidityLevel: number | null;
	humidity: number | null;
	temperature: number | null;
	drying: DryingStatus;
}

export interface AmsUnitStatus {
	id: number;
	type: AmsType;
	/** Humidity level from 1 (wet) to 5 (dry). */
	humidityLevel: number | null;
	/** Relative humidity in percent, on firmware that reports it. */
	humidity: number | null;
	temperature: number | null;
	/** The nozzle this unit feeds, on dual-nozzle printers. */
	nozzle: number | null;
	/** Drying progress. `null` on units that can't dry. */
	drying: DryingStatus | null;
	/** Compartments with their own climate. Empty on every other AMS. */
	zones: AmsZoneStatus[];
	trays: TrayStatus[];
}

/** What the AMS is busy with. */
export type AmsActivity =
	| "idle"
	| "heating_nozzle"
	| "cutting_filament"
	| "pulling_back_filament"
	| "pushing_filament"
	| "purging"
	| "checking_position"
	| "changing_filament"
	| "reading_tag"
	/** Feeding a print, or holding loaded filament. */
	| "assisting"
	| "calibrating"
	| "cold_pull"
	| "switching_hotend"
	| "self_check"
	| "unknown";

export interface AmsStatus {
	units: AmsUnitStatus[];
	/** External spool holders. */
	external: TrayStatus[];
	/** Id of the tray feeding the active nozzle, or `null` if none. */
	activeTray: number | null;
	/** What the AMS is doing, or `null` if the printer didn't say. */
	activity: AmsActivity | null;
}

const AMS_TYPES: Record<number, AmsType> = {
	1: "ams",
	2: "ams_lite",
	3: "ams_2_pro",
	4: "ams_ht",
	5: "ams_lite",
	6: "ams_3h",
	7: "ams_3p",
};

const CAN_DRY = new Set<AmsType>(["ams_2_pro", "ams_ht", "ams_3h", "ams_3p"]);

const DRYING_PHASES: Record<number, DryingStatus["phase"]> = {
	0: "off",
	1: "checking",
	2: "drying",
	3: "cooling",
	4: "stopping",
	5: "error",
	6: "error",
};

const DRYING_BLOCKERS: Record<number, DryingBlocker> = {
	0: "printing",
	1: "insufficient_power",
	2: "ams_busy",
	3: "filament_at_outlet",
	4: "starting",
	5: "not_in_2d_mode",
	6: "already_drying",
	7: "updating_firmware",
	8: "power_adapter_needed",
	9: "stopping",
	10: "unload_filament_manually",
};

// `ams_status` holds the activity in its high byte and, during a filament
// change, the current step in its low byte.
const ACTIVITIES: Record<number, AmsActivity> = {
	0: "idle",
	1: "changing_filament",
	2: "reading_tag",
	3: "assisting",
	4: "calibrating",
	7: "cold_pull",
	8: "switching_hotend",
	16: "self_check",
};

const CHANGE_STEPS: Record<number, AmsActivity> = {
	2: "heating_nozzle",
	3: "cutting_filament",
	4: "pulling_back_filament",
	5: "pushing_filament",
	6: "pushing_filament",
	7: "purging",
	8: "checking_position",
};

function positive(value: unknown): number | null {
	const n = num(value);
	return n !== null && n > 0 ? n : null;
}

/** RFID ids are all zeros on spools without a tag. */
function tagId(value: unknown): string | null {
	const id = str(value);
	return id && !/^0+$/.test(id) ? id : null;
}

function tray(
	raw: RawTray,
	id: number,
	unit: number | null,
	present: boolean | null,
): TrayStatus {
	const material = str(raw.tray_type);
	const min = num(raw.nozzle_temp_min);
	const max = num(raw.nozzle_temp_max);
	const remain = num(raw.remain);
	const remaining = remain !== null && remain >= 0 ? remain : null;
	const grams = num(raw.remain_g);
	const weight = positive(raw.tray_weight);
	const filamentId = str(raw.tray_info_idx);
	const mainColor = color(raw.tray_color);
	const colors = list<string>(raw.cols)
		.map(color)
		.filter((c) => c !== null);
	const dryingTemperature = positive(raw.drying_temp ?? raw.tray_temp);
	const dryingHours = positive(raw.drying_time ?? raw.tray_time);
	const allColors = colors.length > 0 ? colors : mainColor ? [mainColor] : [];
	return {
		id,
		unit,
		slot: unit === null ? 0 : (num(raw.id) ?? 0),
		// A spool the printer couldn't identify is present but has no material.
		empty: material === null && present !== true,
		material,
		color: mainColor,
		colorName:
			(filamentId &&
				filamentColorName(
					filamentId,
					allColors,
					str(raw.tray_id_name) ?? undefined,
				)) ||
			null,
		colors,
		name:
			str(raw.tray_sub_brands) ??
			(filamentId ? (filamentName(filamentId) ?? null) : null),
		filamentId,
		remaining,
		remainingGrams:
			grams !== null && grams >= 0
				? grams
				: weight !== null && remaining !== null
					? Math.round((weight * remaining) / 100)
					: null,
		weight,
		diameter: positive(raw.tray_diameter),
		nozzleTemperature:
			min !== null && max !== null && max > 0 ? { min, max } : null,
		bedTemperature: positive(raw.bed_temp),
		drying:
			dryingTemperature !== null && dryingHours !== null
				? { temperature: dryingTemperature, hours: dryingHours }
				: null,
		pressureAdvance: positive(raw.k),
		spoolId: tagId(raw.tray_uuid),
	};
}

function drying(raw: RawAmsUnit | RawAmsZone): DryingStatus {
	const minutes = num(raw.dry_time) ?? 0;
	const code = bits(raw.info, 4, 4);
	const phase = code === null ? "unknown" : (DRYING_PHASES[code] ?? "unknown");
	const setting = raw.dry_setting;
	// Some firmware leaves the phase at 0 and only counts down the time. Zones
	// always set the phase, and keep a time even while they're off.
	const isZone = raw.zone_slots !== undefined;
	const active =
		phase === "off" || phase === "unknown"
			? !isZone && minutes > 0
			: phase !== "error";
	return {
		active,
		phase,
		remainingMinutes: active ? minutes : 0,
		temperature: positive(setting?.dry_temperature),
		hours: positive(setting?.dry_duration),
		blockedBy: list<number>(raw.dry_sf_reason).map(
			(reason) => DRYING_BLOCKERS[reason] ?? "unknown",
		),
	};
}

/** Temperature and humidity, dropping the zeros sent when there's no sensor. */
function climate(raw: RawAmsUnit | RawAmsZone) {
	return {
		humidityLevel: positive(raw.humidity),
		humidity: positive(raw.humidity_raw),
		temperature: num(raw.temp),
	};
}

function zone(raw: RawAmsZone, index: number): AmsZoneStatus {
	return {
		id: num(raw.zone_id) ?? index,
		slots: list(raw.zone_slots)
			.map(num)
			.filter((slot) => slot !== null),
		...climate(raw),
		drying: drying(raw),
	};
}

function unitType(raw: RawAmsUnit, id: number, model: ModelInfo): AmsType {
	const type = bits(raw.info, 0, 4);
	if (type !== null) return AMS_TYPES[type] ?? "unknown";
	// Older firmware doesn't say, but then only these are possible.
	if (id >= 128) return "ams_ht";
	return model.series === "A" ? "ams_lite" : "ams";
}

function unitNozzle(raw: RawAmsUnit, id: number, model: ModelInfo) {
	if (model.nozzles < 2) return null;
	const nozzle = bits(raw.info, 8, 4);
	if (nozzle === null) return Math.floor(id / 2);
	// 14 means a filament track switch lets the unit feed either nozzle.
	return nozzle === 14 ? null : nozzle;
}

function amsUnit(
	raw: RawAmsUnit,
	model: ModelInfo,
	existBits: unknown,
): AmsUnitStatus {
	const id = num(raw.id) ?? 0;
	const type = unitType(raw, id, model);
	const zones = list<RawAmsZone>(raw.zone_info).map(zone);
	const own = climate(raw);
	// The zone with the most slots stands in for the unit as a whole.
	const main = [...zones].sort((a, b) => b.slots.length - a.slots.length)[0];
	const hasSensor = type !== "ams_lite";
	return {
		id,
		type,
		humidityLevel: hasSensor
			? (own.humidityLevel ?? main?.humidityLevel ?? null)
			: null,
		humidity: hasSensor ? (own.humidity ?? main?.humidity ?? null) : null,
		temperature: hasSensor
			? (own.temperature ?? main?.temperature ?? null)
			: null,
		nozzle: unitNozzle(raw, id, model),
		drying: CAN_DRY.has(type)
			? (zones.find((z) => z.drying.active)?.drying ??
				zones[0]?.drying ??
				drying(raw))
			: null,
		zones,
		trays: list<RawTray>(raw.tray).map((t) => {
			const location = { unit: id, slot: num(t.id) ?? 0 };
			return tray(t, trayId(location), id, flag(existBits, trayBit(location)));
		}),
	};
}

function externalTrays(report: PrintReport): TrayStatus[] {
	const slots = list<RawTray>(report.vir_slot);
	if (slots.length > 0) {
		return slots.map((slot) => tray(slot, num(slot.id) ?? 255, null, null));
	}
	if (!report.vt_tray) return [];
	return [tray(report.vt_tray, num(report.vt_tray.id) ?? 254, null, null)];
}

/** @internal Id of the extruder in use, or `null` while switching. */
export function activeExtruder(report: PrintReport): number | null {
	const id = bits(report.device?.extruder?.state, 4, 4);
	return id === 15 ? null : id;
}

function activeTray(report: PrintReport): number | null {
	// `tray_now` leaves out the unit on dual-nozzle printers and doesn't know
	// about external spools there, so the extruder's own report wins.
	const active = activeExtruder(report);
	const extruder = list<RawExtruder>(report.device?.extruder?.info).find(
		(e, index) => (e.id ?? index) === active,
	);
	if (extruder?.snow !== undefined) return unpackTray(extruder.snow);
	const now = num(report.ams?.tray_now);
	return now === null || now === 255 ? null : now;
}

function activity(report: PrintReport): AmsActivity | null {
	const main = bits(report.ams_status, 8, 8);
	const step = bits(report.ams_status, 0, 8);
	if (main === null || step === null) return null;
	const name = ACTIVITIES[main] ?? "unknown";
	return name === "changing_filament" ? (CHANGE_STEPS[step] ?? name) : name;
}

/** @internal */
export function parseAms(report: PrintReport, model: ModelInfo): AmsStatus {
	const existBits = report.ams?.tray_exist_bits;
	return {
		units: list<RawAmsUnit>(report.ams?.ams).map((unit) =>
			amsUnit(unit, model, existBits),
		),
		external: externalTrays(report),
		activeTray: activeTray(report),
		activity: activity(report),
	};
}

/** @internal Tray ids behind the running job's `mapping` field. */
export function parseMapping(report: PrintReport): (number | null)[] {
	return list(report.mapping).map(unpackTray);
}
