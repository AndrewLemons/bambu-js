import type { HmsAlert } from "../hms";
import { decodeHms, describePrintError, formatPrintError } from "../hms";
import type { ModelInfo } from "../models";
import type { PrintReport, RawAmsUnit, RawTray } from "./report";
import { stageName } from "./stages";

/**
 * What the printer is doing, simplified from `gcode_state`.
 *
 * `preparing` covers heating, levelling, and slicing before the first layer.
 */
export type PrintState =
	| "idle"
	| "preparing"
	| "printing"
	| "paused"
	| "finished"
	| "failed"
	| "offline"
	| "unknown";

/** Print speed presets, as shown on the printer. */
export type SpeedLevel = "silent" | "standard" | "sport" | "ludicrous";

/** A current reading and its target, in °C. */
export interface Temperature {
	current: number | null;
	target: number | null;
}

export interface NozzleStatus {
	/**
	 * Extruder id as the printer reports it. Single-nozzle printers use 0. On
	 * the H2D and other dual-nozzle models, 0 is the right nozzle and 1 the left.
	 */
	id: number;
	temperature: Temperature;
	/** Diameter in millimetres, e.g. `0.4`. */
	diameter: number | null;
	/** e.g. `"hardened_steel"`, `"stainless_steel"`, or `"tungsten_carbide"`. */
	material: string | null;
	/** Flow type, on models that report it. */
	flow: "standard" | "high_flow" | "tpu_high_flow" | null;
}

export interface JobStatus {
	/** The job name shown on the printer (`subtask_name`). */
	name: string | null;
	/** The G-code or 3MF file being printed (`gcode_file`). */
	file: string | null;
	/** Progress in percent. Reported as 0 while the printer is preparing. */
	progress: number;
	/** Minutes left, or `null` when there's no estimate yet. */
	remainingMinutes: number | null;
	layer: number | null;
	totalLayers: number | null;
}

export interface StageStatus {
	id: number;
	/** Display name, e.g. `"Auto bed leveling"`. `null` for unknown ids. */
	name: string | null;
}

export type AmsType = "ams" | "ams_lite" | "ams_2_pro" | "ams_ht" | "unknown";

export interface TrayStatus {
	/**
	 * Tray id the printer uses in commands and `tray_now`: `unit * 4 + slot`
	 * for four-slot units, the unit id for AMS HT, and 254 or 255 for the
	 * external spool holder.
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
	/** Colour as `#RRGGBBAA`, or `null` when unknown. */
	color: string | null;
	/** Every colour of a multi-colour filament, as `#RRGGBBAA`. */
	colors: string[];
	/** Brand or product name, e.g. `"PLA Basic"`. */
	name: string | null;
	/** Bambu filament preset id, e.g. `"GFA00"`. */
	filamentId: string | null;
	/** Remaining filament in percent, when the spool's RFID tag reports it. */
	remaining: number | null;
	/** Recommended nozzle temperature range in °C. */
	nozzleTemperature: { min: number; max: number } | null;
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
	trays: TrayStatus[];
}

export interface AmsStatus {
	units: AmsUnitStatus[];
	/** External spool holders. */
	external: TrayStatus[];
	/** Id of the tray feeding the nozzle, or `null` if none. */
	activeTray: number | null;
}

/** Fan speeds in percent (0–100). `null` means the printer didn't report it. */
export interface FanStatus {
	partCooling: number | null;
	auxiliary: number | null;
	chamber: number | null;
	heatbreak: number | null;
}

export type LightMode = "on" | "off" | "flashing";

/**
 * A model-agnostic snapshot of the printer, derived from its raw reports.
 * Fields the printer hasn't reported are `null` (or empty).
 */
export interface PrinterStatus {
	state: PrintState;
	/** The raw `gcode_state` value, for cases `state` doesn't cover. */
	gcodeState: string | null;
	stage: StageStatus | null;
	job: JobStatus;
	nozzles: NozzleStatus[];
	bed: Temperature;
	/** Chamber temperature in °C, on models with a chamber sensor. */
	chamberTemperature: number | null;
	fans: FanStatus;
	speed: { level: SpeedLevel | null; percent: number | null };
	lights: Partial<Record<string, LightMode>>;
	ams: AmsStatus;
	/** Active Health Management System alerts. */
	hms: HmsAlert[];
	/** The current print error, if any. */
	printError: { code: string; message: string | undefined } | null;
	/** Wi-Fi signal strength in dBm. */
	wifiSignal: number | null;
	/** Whether the SD card or USB drive is mounted. */
	storageMounted: boolean | null;
	camera: {
		/** Whether LAN liveview (RTSP) is on. `null` on models that don't say. */
		liveview: boolean | null;
		recording: boolean | null;
		timelapse: boolean | null;
	};
}

const PRINT_STATES: Record<string, PrintState> = {
	IDLE: "idle",
	PREPARE: "preparing",
	SLICING: "preparing",
	INIT: "preparing",
	RUNNING: "printing",
	PAUSE: "paused",
	FINISH: "finished",
	FAILED: "failed",
	OFFLINE: "offline",
};

const SPEED_LEVELS: Record<number, SpeedLevel> = {
	1: "silent",
	2: "standard",
	3: "sport",
	4: "ludicrous",
};

const AMS_TYPES: Record<number, AmsType> = {
	1: "ams",
	2: "ams_lite",
	3: "ams_2_pro",
	4: "ams_ht",
};

const NOZZLE_MATERIALS: Record<string, string> = {
	H: "hardened_steel",
	S: "stainless_steel",
	T: "tungsten_carbide",
	B: "brass",
};

const NOZZLE_FLOWS: Record<string, NozzleStatus["flow"]> = {
	S: "standard",
	A: "standard",
	X: "standard",
	H: "high_flow",
	E: "high_flow",
	B: "high_flow",
	U: "tpu_high_flow",
};

function num(value: unknown): number | null {
	if (value === undefined || value === null || value === "") return null;
	const n = typeof value === "number" ? value : Number(value);
	return Number.isFinite(n) ? n : null;
}

function str(value: unknown): string | null {
	return typeof value === "string" && value.length > 0 ? value : null;
}

/** Splits a packed `(target << 16) | current` temperature word. */
function unpackTemperature(value: unknown): Temperature {
	const n = num(value);
	if (n === null) return { current: null, target: null };
	return { current: n & 0xffff, target: (n >>> 16) & 0xffff };
}

function fanPercent(value: unknown): number | null {
	const n = num(value);
	if (n === null) return null;
	// Fans report 0–15. Bambu's apps round to the nearest 10%.
	return Math.min(100, Math.round((n / 15) * 10) * 10);
}

function color(value: unknown): string | null {
	const s = str(value)?.toUpperCase();
	if (!s || !/^[0-9A-F]{6}([0-9A-F]{2})?$/.test(s)) return null;
	const full = s.length === 6 ? `${s}FF` : s;
	return full === "00000000" ? null : `#${full}`;
}

function tray(raw: RawTray, id: number, unit: number | null): TrayStatus {
	const material = str(raw.tray_type);
	const min = num(raw.nozzle_temp_min);
	const max = num(raw.nozzle_temp_max);
	const remain = num(raw.remain);
	return {
		id,
		unit,
		slot: num(raw.id) ?? 0,
		empty: material === null,
		material,
		color: color(raw.tray_color),
		colors: (raw.cols ?? []).map(color).filter((c) => c !== null),
		name: str(raw.tray_sub_brands),
		filamentId: str(raw.tray_info_idx),
		remaining: remain !== null && remain >= 0 ? remain : null,
		nozzleTemperature:
			min !== null && max !== null && max > 0 ? { min, max } : null,
	};
}

function amsUnit(raw: RawAmsUnit, model: ModelInfo): AmsUnitStatus {
	const id = num(raw.id) ?? 0;
	const info = raw.info ? Number.parseInt(raw.info, 16) : Number.NaN;
	const hasInfo = Number.isFinite(info);
	const type =
		(hasInfo ? AMS_TYPES[info & 0xf] : undefined) ??
		(id >= 128 ? "ams_ht" : "unknown");
	let nozzle: number | null = null;
	if (model.nozzles > 1) {
		nozzle = hasInfo ? (info >> 8) & 0xf : Math.floor(id / 2);
	}
	return {
		id,
		type,
		humidityLevel: num(raw.humidity),
		humidity: num(raw.humidity_raw),
		temperature: num(raw.temp),
		nozzle,
		trays: (raw.tray ?? []).map((t) => {
			const slot = num(t.id) ?? 0;
			return tray(t, id >= 128 ? id : id * 4 + slot, id);
		}),
	};
}

function nozzles(report: PrintReport): NozzleStatus[] {
	const extruders = report.device?.extruder?.info;
	const nozzleInfo = report.device?.nozzle?.info ?? [];

	const describe = (id: number) => {
		const info = nozzleInfo.find((n) => n.id === id);
		const code = info?.type ?? "";
		return {
			diameter: num(info?.diameter),
			material: NOZZLE_MATERIALS[code.charAt(0)] ?? null,
			flow: NOZZLE_FLOWS[code.charAt(1)] ?? null,
		};
	};

	if (extruders && extruders.length > 0) {
		return extruders
			.map((extruder, index) => {
				const id = extruder.id ?? index;
				return {
					id,
					temperature: unpackTemperature(extruder.temp),
					...describe(id),
				};
			})
			.sort((a, b) => a.id - b.id);
	}

	const fromDevice = nozzleInfo.length > 0 ? describe(0) : null;
	return [
		{
			id: 0,
			temperature: {
				current: num(report.nozzle_temper),
				target: num(report.nozzle_target_temper),
			},
			diameter: num(report.nozzle_diameter) ?? fromDevice?.diameter ?? null,
			material: str(report.nozzle_type) ?? fromDevice?.material ?? null,
			flow: fromDevice?.flow ?? null,
		},
	];
}

function enabled(value: unknown): boolean | null {
	if (value === "enable") return true;
	if (value === "disable") return false;
	return null;
}

/**
 * Builds a {@link PrinterStatus} from a merged raw report.
 *
 * {@link BambuPrinter} does this for you on every update (`printer.status`).
 * Call it directly if you're handling raw reports yourself.
 */
export function parseStatus(
	report: PrintReport,
	model: ModelInfo,
): PrinterStatus {
	const gcodeState = str(report.gcode_state)?.toUpperCase() ?? null;
	const state: PrintState = gcodeState
		? (PRINT_STATES[gcodeState] ?? "unknown")
		: "unknown";
	const preparing = state === "preparing";

	const stageId = num(report.stg_cur);
	const speedLevel = num(report.spd_lvl);
	const printError = num(report.print_error) ?? 0;
	const printErrorCode = formatPrintError(printError);
	const trayNow = num(report.ams?.tray_now);

	const bed =
		report.bed_temper !== undefined
			? {
					current: num(report.bed_temper),
					target: num(report.bed_target_temper),
				}
			: unpackTemperature(report.device?.bed?.info?.temp);

	const external: TrayStatus[] = [];
	if (report.vir_slot && report.vir_slot.length > 0) {
		for (const slot of report.vir_slot) {
			const id = num(slot.id) ?? 255;
			external.push({ ...tray(slot, id, null), slot: 0 });
		}
	} else if (report.vt_tray) {
		const id = num(report.vt_tray.id) ?? 254;
		external.push({ ...tray(report.vt_tray, id, null), slot: 0 });
	}

	const lights: Partial<Record<string, LightMode>> = {};
	for (const light of report.lights_report ?? []) {
		if (
			light.mode === "on" ||
			light.mode === "off" ||
			light.mode === "flashing"
		) {
			lights[light.node] = light.mode;
		}
	}

	const rtspUrl = report.ipcam?.rtsp_url;
	const wifi = str(report.wifi_signal);

	return {
		state,
		gcodeState,
		stage:
			stageId === null
				? null
				: { id: stageId, name: stageName(stageId) ?? null },
		job: {
			name: str(report.subtask_name),
			file: str(report.gcode_file),
			progress: preparing ? 0 : (num(report.mc_percent) ?? 0),
			remainingMinutes: preparing ? null : num(report.mc_remaining_time),
			layer: preparing ? null : num(report.layer_num),
			totalLayers: preparing ? null : num(report.total_layer_num),
		},
		nozzles: nozzles(report),
		bed,
		chamberTemperature: model.chamberSensor
			? (num(report.chamber_temper) ??
				unpackTemperature(report.device?.ctc?.info?.temp).current)
			: null,
		fans: {
			partCooling: fanPercent(report.cooling_fan_speed),
			auxiliary: fanPercent(report.big_fan1_speed),
			chamber: fanPercent(report.big_fan2_speed),
			heatbreak: fanPercent(report.heatbreak_fan_speed),
		},
		speed: {
			level: speedLevel === null ? null : (SPEED_LEVELS[speedLevel] ?? null),
			percent: num(report.spd_mag),
		},
		lights,
		ams: {
			units: (report.ams?.ams ?? []).map((unit) => amsUnit(unit, model)),
			external,
			activeTray: trayNow === null || trayNow === 255 ? null : trayNow,
		},
		hms: (report.hms ?? []).map(decodeHms),
		printError: printErrorCode
			? { code: printErrorCode, message: describePrintError(printError) }
			: null,
		wifiSignal: wifi ? num(Number.parseInt(wifi, 10)) : null,
		storageMounted: typeof report.sdcard === "boolean" ? report.sdcard : null,
		camera: {
			liveview:
				rtspUrl === undefined ? null : rtspUrl !== "disable" && rtspUrl !== "",
			recording: enabled(report.ipcam?.ipcam_record),
			timelapse: enabled(report.ipcam?.timelapse),
		},
	};
}
