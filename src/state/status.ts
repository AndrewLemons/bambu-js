import type { HmsAlert } from "../hms";
import { decodeHms, describePrintError, formatPrintError } from "../hms";
import type { ModelInfo } from "../models";
import type { AmsStatus } from "./ams";
import { parseAms, parseMapping } from "./ams";
import type { HotendRackStatus, NozzleStatus, Temperature } from "./nozzles";
import { parseNozzles, parseRack } from "./nozzles";
import type { PrintReport } from "./report";
import type { PrinterSettings } from "./settings";
import { parseSettings } from "./settings";
import { stageName } from "./stages";
import { bits, flag, list, num, str, unpackTemperature } from "./values";

/**
 * What the printer is doing, simplified from `gcode_state`.
 *
 * `preparing` covers heating, leveling, and slicing before the first layer.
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
	/** Plate number inside the 3MF, starting at 1. */
	plate: number | null;
	/** Bambu Cloud task id. `null` for prints started over the LAN. */
	id: string | null;
	/** Where the print was started: Bambu Cloud, or the LAN or printer itself. */
	source: "cloud" | "local" | null;
	/** When the print started, on firmware that reports it. */
	startedAt: Date | null;
	/** How much of the file the printer has downloaded or prepared, in percent. */
	preparePercent: number | null;
	/**
	 * Tray id for each of the slicer's filaments, in order. `null` for
	 * filaments this plate doesn't use. Empty when the printer didn't say.
	 */
	trays: (number | null)[];
	/** Ids of objects skipped during this print. */
	skippedObjects: number[];
}

export interface StageStatus {
	id: number;
	/** Display name, e.g. `"Auto bed leveling"`. `null` for unknown ids. */
	name: string | null;
}

/** Fan speeds in percent (0-100). `null` means the printer didn't report it. */
export interface FanStatus {
	partCooling: number | null;
	auxiliary: number | null;
	/** The second auxiliary fan, on models that can have one. */
	secondaryAuxiliary: number | null;
	chamber: number | null;
	heatbreak: number | null;
}

/**
 * Where the airflow goes: `cooling` pulls in outside air, `heating` recycles
 * chamber air through the filter, `exhaust` blows it out, and `full_cooling`
 * runs everything.
 */
export type AirDuctMode = "cooling" | "heating" | "exhaust" | "full_cooling";

export interface AirDuctStatus {
	mode: AirDuctMode | null;
	/** Modes this printer accepts in `setAirDuct()`. */
	availableModes: AirDuctMode[];
}

/** The SD card or USB drive. */
export interface StorageStatus {
	state: "missing" | "ready" | "abnormal" | "read_only";
	totalBytes: number | null;
	freeBytes: number | null;
}

export interface FirmwareStatus {
	/** Whether Bambu Lab offers a newer version. `null` if unknown. */
	updateAvailable: boolean | null;
	/** The version on offer. */
	newVersion: string | null;
	/** `true` while an update is being installed. */
	updating: boolean;
	/** Progress of that update in percent. */
	progress: number | null;
}

/** An add-on mounted on the toolhead of an H2 series printer. */
export type Attachment = "laser_10w" | "laser_40w" | "cutter";

export type AirPurifierGear = "off" | "silent" | "standard" | "max" | "auto";

export interface AirPurifierStatus {
	gear: AirPurifierGear | null;
	/** Particulate level it measures. */
	particulates: number | null;
	/** Fan speed in revolutions per minute. */
	rpm: number | null;
}

/** Cameras the live view can switch between. */
export type CameraName = "main" | "birdseye";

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
	/** Every stage of the current or last job, in order. */
	stageQueue: StageStatus[];
	job: JobStatus;
	nozzles: NozzleStatus[];
	/** The hotend rack. `null` on models without one. */
	rack: HotendRackStatus | null;
	bed: Temperature;
	/** Chamber temperature in °C, on models with a chamber sensor. */
	chamberTemperature: number | null;
	/** Target chamber temperature in °C, on models with a chamber heater. */
	chamberTarget: number | null;
	fans: FanStatus;
	/** `null` on models without switchable airflow. */
	airDuct: AirDuctStatus | null;
	/** `null` on models without a door sensor. */
	doorOpen: boolean | null;
	/** Whether the H2 series' top cover is open. `null` on other models. */
	topCoverOpen: boolean | null;
	/** Which axes have been homed. */
	homed: { x: boolean; y: boolean; z: boolean } | null;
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
	storage: StorageStatus | null;
	network: {
		/** The printer's own IPv4 address. */
		ip: string | null;
		/** `true` on Ethernet, `false` on Wi-Fi. */
		wired: boolean | null;
	};
	firmware: FirmwareStatus;
	/**
	 * Whether Developer Mode is on. When it's off, the printer ignores most
	 * commands. `null` on firmware from before the setting existed.
	 */
	developerMode: boolean | null;
	/** Settings from the printer's own menus. */
	settings: PrinterSettings;
	/** The laser or cutter on the toolhead, if any. */
	attachment: Attachment | null;
	/** An attached Bambu Lab air purifier. */
	airPurifier: AirPurifierStatus | null;
	camera: {
		/** Whether LAN liveview (RTSP) is on. `null` on models that don't say. */
		liveview: boolean | null;
		recording: boolean | null;
		timelapse: boolean | null;
		/** e.g. `"1080p"`. */
		resolution: string | null;
		/** The camera the live view shows, on models with several. */
		active: CameraName | null;
		/** Cameras `switchCamera()` accepts. Empty on models with one. */
		available: CameraName[];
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

const AIR_DUCT_MODES: Record<number, AirDuctMode> = {
	0: "cooling",
	1: "heating",
	2: "exhaust",
	3: "full_cooling",
};

const ATTACHMENTS: Record<string, Attachment> = {
	LB00: "laser_10w",
	LB01: "laser_40w",
	CP00: "cutter",
};

const STORAGE_STATES: Record<number, StorageStatus["state"]> = {
	0: "missing",
	1: "ready",
	2: "abnormal",
	3: "read_only",
};

const PURIFIER_GEARS: Record<number, AirPurifierGear> = {
	0: "off",
	1: "silent",
	2: "standard",
	3: "max",
	15: "auto",
};

const CAMERAS: Record<number, CameraName> = { 4: "main", 5: "birdseye" };

const UPDATING = new Set([
	"DOWNLOADING",
	"FLASHING",
	"UPGRADE_REQUEST",
	"PRE_FLASH_START",
	"PRE_FLASH_SUCCESS",
]);

const IDLE_STAGE = -1;

function fanPercent(value: unknown): number | null {
	const n = num(value);
	if (n === null) return null;
	// Fans report 0-15. Bambu's apps round to the nearest 10%.
	return Math.min(100, Math.round((n / 15) * 10) * 10);
}

function fans(report: PrintReport): FanStatus {
	const parts = list<{ id: number; state?: number }>(
		report.device?.airduct?.parts,
	);
	// Newer models report exact percentages here and leave the old fields at 0.
	const part = (id: number) =>
		bits(parts.find((p) => p.id === id)?.state, 0, 8);
	const hasParts = parts.length > 0;
	return {
		partCooling: hasParts ? part(16) : fanPercent(report.cooling_fan_speed),
		auxiliary: hasParts ? part(32) : fanPercent(report.big_fan1_speed),
		secondaryAuxiliary: part(160),
		chamber: hasParts ? part(48) : fanPercent(report.big_fan2_speed),
		heatbreak: fanPercent(report.heatbreak_fan_speed),
	};
}

function airDuct(report: PrintReport, model: ModelInfo): AirDuctStatus | null {
	const duct = report.device?.airduct;
	if (!model.airDuct || !duct) return null;
	return {
		mode: AIR_DUCT_MODES[num(duct.modeCur) ?? -1] ?? null,
		availableModes: list<{ modeId: number }>(duct.modeList)
			.map((mode) => AIR_DUCT_MODES[mode.modeId])
			.filter((mode) => mode !== undefined),
	};
}

function storage(report: PrintReport): StorageStatus | null {
	const code = bits(report.aux, 12, 2) ?? bits(report.home_flag, 8, 2);
	const state =
		code !== null
			? STORAGE_STATES[code]
			: typeof report.sdcard === "boolean"
				? report.sdcard
					? "ready"
					: "missing"
				: undefined;
	if (!state) return null;
	const drive = list<{ name: string; total?: string; used?: string }>(
		report.device?.storage,
	).find((s) => s.name === "usb");
	const total = num(drive?.total) ?? num(report.ipcam?.tl_external_total_kb);
	const used = num(drive?.used);
	const free =
		total !== null && used !== null
			? total - used
			: num(report.ipcam?.tl_external_free_kb);
	const known = total !== null && total > 0;
	return {
		state,
		totalBytes: known ? total * 1024 : null,
		freeBytes: known && free !== null ? free * 1024 : null,
	};
}

/** Addresses are 32-bit integers with the first octet in the lowest byte. */
function ipAddress(value: unknown): string | null {
	const n = num(value);
	if (!n) return null;
	return [0, 8, 16, 24].map((shift) => (n >>> shift) & 0xff).join(".");
}

function firmware(report: PrintReport): FirmwareStatus {
	const upgrade = report.upgrade_state;
	const state = num(upgrade?.new_version_state);
	const available = state === 1 ? true : state === 2 ? false : null;
	const updating = UPDATING.has(str(upgrade?.status) ?? "");
	const ota = list<{ name?: string; new_ver?: string }>(
		upgrade?.new_ver_list,
	).find((module) => module.name === "ota");
	return {
		updateAvailable: available,
		newVersion: available
			? (str(upgrade?.ota_new_version_number) ?? str(ota?.new_ver))
			: null,
		updating,
		progress: updating ? num(upgrade?.progress) : null,
	};
}

function developerMode(report: PrintReport): boolean | null {
	// The bit means that commands have to be signed.
	const signed = flag(report.fun, 29) ?? flag(report.flag3, 4);
	return signed === null ? null : !signed;
}

function doorOpen(report: PrintReport, model: ModelInfo): boolean | null {
	if (!model.doorSensor) return null;
	// The first X models report it in a different place from everything since.
	const old = model.id === "X1" || model.id === "X1C" || model.id === "X1E";
	return flag(old ? report.home_flag : report.stat, 23);
}

function airPurifier(report: PrintReport): AirPurifierStatus | null {
	if (!flag(report.aux, 37)) return null;
	const aps = report.device?.aps;
	return {
		gear: PURIFIER_GEARS[num(aps?.gear) ?? -1] ?? null,
		particulates: num(aps?.pm),
		rpm: num(aps?.rpm),
	};
}

function stage(id: number): StageStatus {
	return { id, name: stageName(id) ?? null };
}

function currentStage(
	report: PrintReport,
	state: PrintState,
): StageStatus | null {
	const id = num(report.stage?._id) ?? num(report.stg_cur);
	if (id === null) return null;
	// 0 means printing, but it's also what some printers report between jobs.
	const idle =
		state === "failed" ||
		(id === 0 &&
			(state === "idle" ||
				state === "finished" ||
				report.print_type === "idle"));
	return stage(idle ? IDLE_STAGE : id);
}

function plate(report: PrintReport): number | null {
	const fromFile = str(report.gcode_file)?.match(/plate_(\d+)\.gcode$/i)?.[1];
	return num(report.plate_idx) || num(fromFile);
}

function jobId(value: unknown): string | null {
	const id = str(value);
	return id === "0" ? null : id;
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

	const speedLevel = num(report.spd_lvl);
	const printError = num(report.print_error) ?? 0;
	const printErrorCode = formatPrintError(printError);
	const chamber = unpackTemperature(report.device?.ctc?.info?.temp);
	const startedAt = num(report.gcode_start_time);
	const storageStatus = storage(report);
	const source = report.print_type;

	const bed =
		report.bed_temper !== undefined
			? {
					current: num(report.bed_temper),
					target: num(report.bed_target_temper),
				}
			: unpackTemperature(report.device?.bed?.info?.temp);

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
		stage: currentStage(report, state),
		stageQueue: list<number>(report.stg).map(stage),
		job: {
			name: str(report.subtask_name),
			file: str(report.gcode_file),
			progress: preparing ? 0 : (num(report.mc_percent) ?? 0),
			remainingMinutes: preparing ? null : num(report.mc_remaining_time),
			layer: preparing ? null : num(report.layer_num),
			totalLayers: preparing ? null : num(report.total_layer_num),
			plate: plate(report),
			id: jobId(report.task_id),
			source: source === "cloud" || source === "local" ? source : null,
			startedAt: startedAt ? new Date(startedAt * 1000) : null,
			preparePercent: num(report.gcode_file_prepare_percent),
			trays: parseMapping(report),
			skippedObjects: [...list<number>(report.s_obj)],
		},
		nozzles: parseNozzles(report),
		rack: parseRack(report, model),
		bed,
		chamberTemperature: model.chamberSensor
			? (num(report.chamber_temper) ?? chamber.current)
			: null,
		chamberTarget:
			model.maxTemperatures.chamber !== null
				? (chamber.target ?? num(report.ctt))
				: null,
		fans: fans(report),
		airDuct: airDuct(report, model),
		doorOpen: doorOpen(report, model),
		topCoverOpen: model.id.startsWith("H2") ? flag(report.stat, 24) : null,
		homed:
			num(report.home_flag) === null
				? null
				: {
						x: flag(report.home_flag, 0) === true,
						y: flag(report.home_flag, 1) === true,
						z: flag(report.home_flag, 2) === true,
					},
		speed: {
			level: speedLevel === null ? null : (SPEED_LEVELS[speedLevel] ?? null),
			percent: num(report.spd_mag),
		},
		lights,
		ams: parseAms(report, model),
		hms: (report.hms ?? []).map((entry) => decodeHms(entry, model)),
		printError: printErrorCode
			? { code: printErrorCode, message: describePrintError(printError) }
			: null,
		wifiSignal: wifi ? num(Number.parseInt(wifi, 10)) : null,
		storageMounted:
			typeof report.sdcard === "boolean"
				? report.sdcard
				: storageStatus && storageStatus.state === "ready",
		storage: storageStatus,
		network: {
			ip:
				list<{ ip: number }>(report.net?.info)
					.map((net) => ipAddress(net.ip))
					.find((ip) => ip !== null) ?? null,
			wired: flag(report.net?.conf, 0),
		},
		firmware: firmware(report),
		developerMode: developerMode(report),
		settings: parseSettings(report, model),
		attachment: report.device?.ext_tool?.mount
			? (ATTACHMENTS[report.device.ext_tool.type ?? ""] ?? null)
			: null,
		airPurifier: airPurifier(report),
		camera: {
			liveview:
				rtspUrl === undefined ? null : rtspUrl !== "disable" && rtspUrl !== "",
			recording: enabled(report.ipcam?.ipcam_record),
			timelapse: enabled(report.ipcam?.timelapse),
			resolution: str(report.ipcam?.resolution),
			active: CAMERAS[num(report.ipcam?.current_liveview) ?? -1] ?? null,
			available: list<number>(report.ipcam?.support_liveview_cams)
				.map((id) => CAMERAS[id])
				.filter((name) => name !== undefined),
		},
	};
}
