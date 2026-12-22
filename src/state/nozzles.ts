import type { ModelInfo } from "../models";
import { activeExtruder } from "./ams";
import type { PrintReport, RawExtruder, RawNozzleInfo } from "./report";
import { unpackTray } from "./trays";
import { bits, color, flag, list, num, str, unpackTemperature } from "./values";

/** A current reading and its target, in °C. */
export interface Temperature {
	current: number | null;
	target: number | null;
}

export type NozzleFlow =
	| "standard"
	| "high_flow"
	| "tpu_high_flow"
	/** For 2.85 mm TPU. */
	| "tpu_285";

export interface NozzleStatus {
	/**
	 * Extruder id as the printer reports it. Single-nozzle printers use 0. On
	 * the H2 series, 0 is the right nozzle and 1 the left. On the X2D, 0 is the
	 * auxiliary nozzle and 1 the main one.
	 */
	id: number;
	/** Whether this is the nozzle in use. */
	active: boolean;
	temperature: Temperature;
	/** Diameter in millimetres, e.g. `0.4`. */
	diameter: number | null;
	/** e.g. `"hardened_steel"`, `"stainless_steel"`, or `"tungsten_carbide"`. */
	material: string | null;
	/** Flow type, on models that report it. */
	flow: NozzleFlow | null;
	/** Id of the tray loaded into this nozzle, or `null` if none. */
	tray: number | null;
	/** Whether the extruder's sensor sees filament. */
	filamentDetected: boolean | null;
}

/** One hotend belonging to a hotend rack, on the H2C, H3C, and P3C. */
export interface HotendStatus {
	/** Its slot in the rack, starting at 0. */
	slot: number;
	/** `true` while it's on the toolhead instead of in the rack. */
	mounted: boolean;
	/** `true` when the printer reports a fault with it. */
	abnormal: boolean;
	/** Current and target temperature. `null` on racks that don't heat hotends. */
	temperature: Temperature;
	/** Highest temperature it's rated for, in °C. */
	maxTemperature: number | null;
	diameter: number | null;
	material: string | null;
	flow: NozzleFlow | null;
	/** Preset id of the filament it last printed. */
	filamentId: string | null;
	/** Color of that filament, as `#RRGGBBAA`. */
	color: string | null;
	/** Id of the tray that feeds it, on the H3C and P3C. */
	tray: number | null;
	/** Total printing time in hours. */
	printHours: number | null;
	/** How many times it's been picked up. */
	swaps: number | null;
	wear: number | null;
	serial: string | null;
}

export interface HotendRackStatus {
	/** Where the rack is. `a` and `b` are the two rows of the H2C's rack. */
	position: "up" | "down" | "a" | "b" | "center" | null;
	/** `true` while the rack is moving or swapping a hotend. */
	busy: boolean;
	hotends: HotendStatus[];
}

const MATERIALS: Record<string, string> = {
	"00": "stainless_steel",
	"01": "hardened_steel",
	"05": "tungsten_carbide",
};

const FLOWS: Record<string, NozzleFlow> = {
	S: "standard",
	A: "standard",
	X: "standard",
	H: "high_flow",
	E: "high_flow",
	B: "high_flow",
	U: "tpu_high_flow",
	T: "tpu_285",
};

/**
 * Decodes a nozzle type, which is either spelled out (`"hardened_steel"`) or
 * a code such as `"HS01-0.4"`: `H` for hotend, a flow letter, two digits for
 * the material, and sometimes the diameter.
 */
function nozzleType(value: unknown) {
	const type = str(value);
	const code = type?.match(/^H([A-Z])(\d{2})(?:-(\d+(?:\.\d+)?))?/);
	if (code) {
		return {
			material: MATERIALS[code[2] ?? ""] ?? null,
			flow: FLOWS[code[1] ?? ""] ?? null,
			diameter: num(code[3]),
		};
	}
	const known = type !== null && /^[a-z_]+$/.test(type);
	return { material: known ? type : null, flow: null, diameter: null };
}

function describe(info: RawNozzleInfo | undefined) {
	const type = nozzleType(info?.type);
	const diameter = num(info?.diameter);
	return {
		// The report has 32-bit floats in it, such as 0.4000000059604645.
		diameter:
			diameter === null ? type.diameter : Math.round(diameter * 100) / 100,
		material: type.material,
		flow: type.flow,
	};
}

/** Hotends live here too; ids from 16 up are in the rack. */
const FIRST_RACK_ID = 16;

function nozzleInfo(report: PrintReport): readonly RawNozzleInfo[] {
	// Some X1 firmware sends a number instead of the list.
	return list<RawNozzleInfo>(report.device?.nozzle?.info);
}

/** @internal */
export function parseNozzles(report: PrintReport): NozzleStatus[] {
	const mounted = nozzleInfo(report).filter((n) => (n.id ?? 0) < FIRST_RACK_ID);
	const extruders = list<RawExtruder>(report.device?.extruder?.info);
	const top = nozzleType(report.nozzle_type);
	const topDiameter = num(report.nozzle_diameter) ?? top.diameter;

	if (extruders.length > 0) {
		const active = activeExtruder(report);
		return extruders
			.map((extruder, index) => {
				const id = extruder.id ?? index;
				const nozzle = describe(mounted.find((n) => n.id === id));
				const only = extruders.length === 1;
				return {
					id,
					active: only || id === active,
					temperature: unpackTemperature(extruder.temp),
					diameter: nozzle.diameter ?? (only ? topDiameter : null),
					material: nozzle.material ?? (only ? top.material : null),
					flow: nozzle.flow ?? (only ? top.flow : null),
					tray: unpackTray(extruder.snow),
					filamentDetected: flag(extruder.info, 1),
				};
			})
			.sort((a, b) => a.id - b.id);
	}

	const nozzle = describe(mounted.find((n) => n.id === 0));
	const tray = num(report.ams?.tray_now);
	return [
		{
			id: 0,
			active: true,
			temperature: {
				current: num(report.nozzle_temper),
				target: num(report.nozzle_target_temper),
			},
			diameter: topDiameter ?? nozzle.diameter,
			material: top.material ?? nozzle.material,
			flow: nozzle.flow ?? top.flow,
			tray: tray === 255 ? null : tray,
			filamentDetected: flag(report.hw_switch_state, 0),
		},
	];
}

function hotend(info: RawNozzleInfo): HotendStatus {
	const id = info.id ?? 0;
	const seconds = num(info.p_t);
	return {
		slot: num(info.addr_id) ?? id - FIRST_RACK_ID,
		mounted: id < FIRST_RACK_ID,
		abnormal: bits(info.stat, 1, 2) === 1,
		temperature: unpackTemperature(info.temp),
		maxTemperature: num(info.tm) || null,
		...describe(info),
		filamentId: str(info.fila_id),
		color: color(info.color_m),
		tray: unpackTray(info.snow),
		printHours: seconds === null ? null : Math.round(seconds / 36) / 100,
		swaps: num(info.c_t),
		wear: num(info.wear),
		serial: str(info.sn),
	};
}

/** @internal */
export function parseRack(
	report: PrintReport,
	model: ModelInfo,
): HotendRackStatus | null {
	const holder = report.device?.holder;
	if (model.rackSlots === 0 || !holder) return null;
	const positions: Record<number, HotendRackStatus["position"]> =
		model.nozzles > 1
			? { 1: "a", 2: "b", 3: "center" }
			: { 1: "down", 2: "up", 3: "center" };
	return {
		position: positions[num(holder.pos) ?? 0] ?? null,
		busy: (num(holder.stat) ?? 0) > 0,
		hotends: nozzleInfo(report)
			.filter((n) => (n.id ?? 0) >= FIRST_RACK_ID || n.addr_id !== undefined)
			.map(hotend)
			.sort((a, b) => a.slot - b.slot),
	};
}
