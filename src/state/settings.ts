import type { ModelInfo } from "../models";
import type { PrintReport } from "./report";
import { bits, flag, str } from "./values";

/** How readily a detector reacts, or `"off"`. */
export type DetectorLevel = "off" | "low" | "medium" | "high";

/** What the printer does when its door opens during a print. */
export type DoorOpenAction = "off" | "warn" | "pause" | "slow_down";

/**
 * Options from the printer's settings screens. Change them with
 * `updateSettings()`. `null` means the printer doesn't have the option or
 * didn't report it.
 */
export interface PrinterSettings {
	/** Beeps for things like finished prints. */
	promptSound: boolean | null;
	/** Carry on with a matching spool when one runs out. */
	autoRefill: boolean | null;
	/** Read a spool's RFID tag when it's inserted into the AMS. */
	readTagOnInsert: boolean | null;
	/** Read every spool's RFID tag when the printer starts. */
	readTagsOnStartup: boolean | null;
	/** Estimate how much filament is left on Bambu Lab spools. */
	estimateRemaining: boolean | null;
	/** Recover from skipped steps instead of failing the print. */
	stepLossRecovery: boolean | null;
	doorOpenAction: DoorOpenAction | null;

	/**
	 * Stop when the camera sees a failed print, on printers that don't have the
	 * separate detectors below.
	 */
	aiMonitoring: DetectorLevel | null;
	spaghettiDetection: DetectorLevel | null;
	purgePileupDetection: DetectorLevel | null;
	nozzleClumpingDetection: DetectorLevel | null;
	/** Stop when nothing comes out of the nozzle. A series printers have no levels. */
	airPrintingDetection: DetectorLevel | "on" | null;
	/** Scan the first layer (X1 series). */
	firstLayerInspection: boolean | null;
	/** Check that the build plate matches the one the file was sliced for. */
	buildPlateDetection: boolean | null;
	/** Check that the build plate sits straight. */
	plateAlignmentDetection: boolean | null;
	/** Look for objects left on the build plate. */
	foreignObjectDetection: boolean | null;
	/** Stop when the print moves on the plate. */
	displacementDetection: boolean | null;
	filamentTangleDetection: boolean | null;
	nozzleBlobDetection: boolean | null;
}

const LEVELS: Record<number, DetectorLevel> = {
	0: "low",
	1: "medium",
	2: "high",
};

const DOOR_ACTIONS: Record<number, DoorOpenAction> = {
	0: "off",
	1: "warn",
	2: "pause",
	3: "slow_down",
};

/** A detector packed as an enabled bit followed by two sensitivity bits. */
function detector(
	cfg: unknown,
	bit: number,
	supported: boolean | null,
): DetectorLevel | null {
	const on = flag(cfg, bit);
	if (on === null || supported === false) return null;
	return on ? (LEVELS[bits(cfg, bit + 1, 2) ?? -1] ?? "medium") : "off";
}

function aiMonitoring(report: PrintReport): DetectorLevel | null {
	const on = report.xcam?.printing_monitor ?? report.xcam?.spaghetti_detector;
	if (typeof on !== "boolean") return null;
	if (!on) return "off";
	const level = str(report.xcam?.halt_print_sensitivity);
	return level === "low" || level === "high" ? level : "medium";
}

function boolean(value: unknown): boolean | null {
	return typeof value === "boolean" ? value : null;
}

/** Returns `value` unless the printer says it doesn't have the option. */
function ifSupported<T>(supported: boolean | null, value: T): T | null {
	return supported === false ? null : value;
}

function airPrinting(report: PrintReport, model: ModelInfo) {
	const level = detector(report.xcam?.cfg, 16, flag(report.fun, 45));
	if (level !== null || model.series !== "A") return level;
	if (!flag(report.home_flag, 29)) return null;
	return flag(report.home_flag, 28) ? "on" : "off";
}

/** @internal */
export function parseSettings(
	report: PrintReport,
	model: ModelInfo,
): PrinterSettings {
	// Newer firmware sends hex words: `cfg` has the values, `fun` what's
	// supported. Older firmware packs both into `home_flag`.
	const { cfg, fun, fun2, home_flag: home, xcam } = report;
	const modern = str(cfg) !== null && str(fun) !== null;
	const read = (cfgBit: number, homeBit: number) =>
		modern ? flag(cfg, cfgBit) : flag(home, homeBit);
	const supports = (funBit: number, homeBit: number) =>
		modern ? flag(fun, funBit) : flag(home, homeBit);

	return {
		promptSound: ifSupported(supports(8, 18), read(22, 17)),
		autoRefill: read(18, 10),
		readTagOnInsert: modern ? flag(cfg, 0) : boolean(report.ams?.insert_flag),
		readTagsOnStartup: modern
			? flag(cfg, 1)
			: boolean(report.ams?.power_on_flag),
		estimateRemaining: read(17, 7),
		stepLossRecovery: read(16, 4),
		doorOpenAction:
			modern && flag(fun, 12)
				? (DOOR_ACTIONS[bits(cfg, 20, 2) ?? -1] ?? null)
				: null,

		aiMonitoring: flag(fun, 42) ? null : aiMonitoring(report),
		spaghettiDetection: detector(xcam?.cfg, 7, flag(fun, 42)),
		purgePileupDetection: detector(xcam?.cfg, 10, flag(fun, 43)),
		nozzleClumpingDetection: detector(xcam?.cfg, 13, flag(fun, 44)),
		airPrintingDetection: airPrinting(report, model),
		firstLayerInspection: boolean(xcam?.first_layer_inspector),
		buildPlateDetection: boolean(xcam?.buildplate_marker_detector),
		plateAlignmentDetection: flag(fun2, 2) ? flag(xcam?.cfg, 20) : null,
		foreignObjectDetection: flag(fun2, 13) ? flag(xcam?.cfg, 21) : null,
		displacementDetection: flag(fun2, 14) ? flag(xcam?.cfg, 22) : null,
		filamentTangleDetection: ifSupported(supports(9, 19), read(23, 20)),
		nozzleBlobDetection: ifSupported(supports(13, 25), read(24, 24)),
	};
}
