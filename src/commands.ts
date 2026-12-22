/**
 * Builders for the JSON payloads the printer accepts on its request topic.
 *
 * {@link BambuPrinter} wraps all of these in methods, so most code never
 * needs this module directly. It's useful for sending a command the printer
 * class doesn't wrap (`printer.publish(commands.gcode("M400"))`) or for
 * building payloads in another transport.
 *
 * Payloads don't include a `sequence_id`; `printer.publish()` and
 * `printer.request()` add one.
 *
 * @module
 */
import { BambuError } from "./errors";
import type { FanName, LightNode, ModelInfo } from "./models";
import type { PrinterSettings } from "./state/settings";
import type {
	AirDuctMode,
	AirPurifierGear,
	CameraName,
	LightMode,
	SpeedLevel,
} from "./state/status";
import {
	isExternal,
	type TrayLocation,
	trayId,
	trayLocation,
} from "./state/trays";

/**
 * A request payload: one top-level section (`print`, `system`, `pushing`,
 * `info`, ...) holding the command fields.
 */
export type Command = Record<string, Record<string, unknown>>;

/** Build plates accepted by `bed_type`. `auto` keeps the printer's own setting. */
export type BedType =
	| "auto"
	| "cool_plate"
	| "supertack_plate"
	| "eng_plate"
	| "hot_plate"
	| "textured_plate";

export type { FanName };

const SPEED_IDS: Record<SpeedLevel, string> = {
	silent: "1",
	standard: "2",
	sport: "3",
	ludicrous: "4",
};

const FAN_INDEX: Record<FanName, number> = {
	partCooling: 1,
	auxiliary: 2,
	chamber: 3,
	secondaryAuxiliary: 10,
};

const AIR_DUCT_IDS: Record<AirDuctMode, number> = {
	cooling: 0,
	heating: 1,
	exhaust: 2,
	full_cooling: 3,
};

const PURIFIER_GEARS: Record<AirPurifierGear, number> = {
	off: 0,
	silent: 1,
	standard: 2,
	max: 3,
	auto: 15,
};

const CAMERA_IDS: Record<CameraName, number> = { main: 4, birdseye: 5 };

function invalid(message: string): BambuError {
	return new BambuError("INVALID_ARGUMENT", message);
}

/** Asks the printer to send its complete state. Don't send this more than every 10 seconds or so; firmware lags if you do. */
export function pushAll(): Command {
	return { pushing: { command: "pushall", version: 1, push_target: 1 } };
}

/** Asks for firmware versions of every module. */
export function getVersion(): Command {
	return { info: { command: "get_version" } };
}

/** Pauses the current print. */
export function pause(): Command {
	return { print: { command: "pause", param: "" } };
}

/** Resumes a paused print. */
export function resume(): Command {
	return { print: { command: "resume", param: "" } };
}

/** Stops (cancels) the current print. The printer reports `FAILED` afterwards. */
export function stop(): Command {
	return { print: { command: "stop", param: "" } };
}

/** Sets the print speed preset. */
export function setSpeed(level: SpeedLevel): Command {
	const param = SPEED_IDS[level];
	if (!param) {
		throw invalid(
			`Speed must be one of ${Object.keys(SPEED_IDS).join(", ")}; got "${level}".`,
		);
	}
	return { print: { command: "print_speed", param } };
}

/** Timing for `flashing` light mode, in milliseconds. */
export interface FlashOptions {
	onTime?: number;
	offTime?: number;
	/** How many times to flash. */
	loops?: number;
	/** Pause between loops. */
	interval?: number;
}

/** Turns a light on or off, or makes it flash. */
export function setLight(
	node: LightNode,
	mode: LightMode,
	flash: FlashOptions = {},
): Command {
	return {
		system: {
			command: "ledctrl",
			led_node: node,
			led_mode: mode,
			led_on_time: flash.onTime ?? 500,
			led_off_time: flash.offTime ?? 500,
			loop_times: flash.loops ?? 0,
			interval_time: flash.interval ?? 0,
		},
	};
}

/**
 * Runs G-code. Pass several lines as an array or a newline-separated string.
 *
 * Firmware from 2025 onward only accepts this when Developer Mode (LAN only)
 * is on.
 */
export function gcode(lines: string | readonly string[]): Command {
	const text = (typeof lines === "string" ? lines : lines.join("\n")).trim();
	if (!text) throw invalid("G-code must not be empty.");
	return { print: { command: "gcode_line", param: `${text}\n` } };
}

function temperature(value: number, label: string): number {
	if (!Number.isFinite(value) || value < 0 || value > 500) {
		throw invalid(`${label} must be between 0 and 500 °C; got ${value}.`);
	}
	return Math.round(value);
}

/** Looks up `key`, or throws an error that lists what's allowed. */
function pick<K extends string>(
	table: Record<K, number>,
	key: K,
	label: string,
): number {
	const value = Object.hasOwn(table, key) ? table[key] : undefined;
	if (value === undefined) {
		throw invalid(
			`${label} must be one of ${Object.keys(table).join(", ")}; got "${key}".`,
		);
	}
	return value;
}

/**
 * Sets the nozzle target temperature in °C.
 *
 * @param nozzle - Which nozzle to heat, as in {@link NozzleStatus.id}. Only
 *   dual-nozzle printers accept this. Without it, the active nozzle is used.
 */
export function setNozzleTemperature(
	celsius: number,
	nozzle?: number,
): Command {
	const target = temperature(celsius, "Nozzle temperature");
	if (nozzle === undefined) return gcode(`M104 S${target}`);
	return {
		print: {
			command: "set_nozzle_temp",
			extruder_index: nozzle,
			target_temp: target,
		},
	};
}

/** Sets the bed target temperature in °C (`M140`). */
export function setBedTemperature(celsius: number): Command {
	return gcode(`M140 S${temperature(celsius, "Bed temperature")}`);
}

/**
 * Sets the chamber target temperature in °C (`M141`). Pass 0 to turn the
 * heater off.
 */
export function setChamberTemperature(
	model: ModelInfo,
	celsius: number,
): Command {
	const max = model.maxTemperatures.chamber;
	if (max === null) {
		throw new BambuError(
			"NOT_SUPPORTED",
			`The ${model.name} doesn't have a chamber heater.`,
		);
	}
	if (!Number.isFinite(celsius) || celsius < 0 || celsius > max) {
		throw invalid(
			`Chamber temperature must be between 0 and ${max} °C; got ${celsius}.`,
		);
	}
	const heat = `M141 S${Math.round(celsius)}`;
	if (model.id === "X1E") return gcode(heat);
	// Heating needs the air duct in its heating mode. The printer cools the
	// chamber down to temperatures of 40 °C and below.
	return gcode(celsius > 40 ? ["M145 P1", heat] : [heat, "M145 P0"]);
}

/** Sets where the airflow goes. */
export function setAirDuct(mode: AirDuctMode): Command {
	return {
		print: {
			command: "set_airduct",
			modeId: pick(AIR_DUCT_IDS, mode, "Air duct mode"),
			submode: -1,
		},
	};
}

/** Sets the speed of an attached Bambu Lab air purifier. */
export function setAirPurifier(gear: AirPurifierGear): Command {
	return {
		print: {
			command: "part_control",
			module: "aps",
			action: String(pick(PURIFIER_GEARS, gear, "Air purifier gear")),
		},
	};
}

/** Sets a fan's speed in percent (`M106`). */
export function setFan(fan: FanName, percent: number): Command {
	const index = FAN_INDEX[fan];
	if (!index) {
		throw invalid(
			`Fan must be one of ${Object.keys(FAN_INDEX).join(", ")}; got "${fan}".`,
		);
	}
	if (!Number.isFinite(percent) || percent < 0 || percent > 100) {
		throw invalid(`Fan speed must be between 0 and 100; got ${percent}.`);
	}
	return gcode(`M106 P${index} S${Math.round((percent / 100) * 255)}`);
}

/** Homes all axes (`G28`). */
export function home(): Command {
	return gcode("G28");
}

/** A relative move in millimetres. */
export interface Move {
	x?: number;
	y?: number;
	/** Positive values move the nozzle and the bed apart. */
	z?: number;
}

/**
 * Moves the axes by a distance in millimetres. Home the printer first:
 * without that it can't tell where the limits are.
 */
export function move(distance: Move): Command {
	const axes = (["x", "y", "z"] as const).filter((axis) => {
		const value = distance[axis] ?? 0;
		if (!Number.isFinite(value)) {
			throw invalid(`Distances must be numbers; got ${value}.`);
		}
		return value !== 0;
	});
	if (axes.length === 0)
		throw invalid("Pass a distance for at least one axis.");
	return gcode([
		// Turn the limits on for this move, then restore the previous settings.
		"M211 S",
		"M211 X1 Y1 Z1",
		"M1002 push_ref_mode",
		"G91",
		...axes.map(
			(axis) =>
				`G1 ${axis.toUpperCase()}${distance[axis]} F${axis === "z" ? 900 : 3000}`,
		),
		"M1002 pop_ref_mode",
		"M211 R",
	]);
}

/**
 * Pushes filament out of the nozzle, or pulls it back if `millimetres` is
 * negative. The nozzle has to be hot.
 *
 * @param nozzle - Which nozzle to use, on dual-nozzle printers. Defaults to
 *   the active one.
 */
export function extrude(millimetres: number, nozzle?: number): Command {
	if (!Number.isFinite(millimetres) || millimetres === 0) {
		throw invalid(
			`The distance must be a non-zero number; got ${millimetres}.`,
		);
	}
	if (nozzle === undefined) {
		return gcode(["M83", `G0 E${millimetres} F900`]);
	}
	return {
		print: {
			command: "set_extrusion_length",
			extruder_index: nozzle,
			length: Math.trunc(millimetres),
		},
	};
}

/** Steps for {@link calibrate}. Not every model has every step. */
export interface CalibrationSteps {
	bedLeveling?: boolean;
	vibration?: boolean;
	motorNoise?: boolean;
	/** Micro Lidar, on the X1 series. */
	lidar?: boolean;
	/** Offset between the nozzles, on dual-nozzle printers. */
	nozzleOffset?: boolean;
	highTemperatureBedLeveling?: boolean;
	nozzleClumpingDetection?: boolean;
}

/** Runs the printer's calibration, the same as from its touchscreen. */
export function calibrate(steps: CalibrationSteps): Command {
	const option =
		(steps.lidar ? 1 << 0 : 0) |
		(steps.bedLeveling ? 1 << 1 : 0) |
		(steps.vibration ? 1 << 2 : 0) |
		(steps.motorNoise ? 1 << 3 : 0) |
		(steps.nozzleOffset ? 1 << 4 : 0) |
		(steps.highTemperatureBedLeveling ? 1 << 5 : 0) |
		(steps.nozzleClumpingDetection ? 1 << 6 : 0);
	if (option === 0) throw invalid("Pass at least one calibration step.");
	return { print: { command: "calibration", option } };
}

/** Skips objects in the current print, by the ids the slicer gave them. */
export function skipObjects(ids: readonly number[]): Command {
	if (ids.length === 0) throw invalid("Pass at least one object id to skip.");
	return { print: { command: "skip_objects", obj_list: [...ids] } };
}

/** Dismisses a print error, the same as closing its dialog on the printer. */
export function clearPrintError(printError: number, subtaskId = "0"): Command {
	return {
		print: {
			command: "clean_print_error",
			subtask_id: subtaskId,
			print_error: printError,
		},
	};
}

/** Nozzle temperatures for a filament change, in °C. Both default to 220. */
export interface FilamentChangeTemperatures {
	/** For the filament that's loaded now. */
	current?: number;
	/** For the new filament. */
	target?: number;
}

function changeFilament(
	fields: Record<string, number>,
	temperatures: FilamentChangeTemperatures,
): Command {
	return {
		print: {
			command: "ams_change_filament",
			...fields,
			curr_temp: temperatures.current ?? 220,
			tar_temp: temperatures.target ?? 220,
		},
	};
}

/**
 * Loads filament from a tray into the nozzle.
 *
 * @param tray - Tray id as in {@link TrayStatus.id}, or its unit and slot. An
 *   external spool is 255, or 254 for the left one on dual-nozzle printers.
 */
export function loadFilament(
	tray: number | TrayLocation,
	temperatures: FilamentChangeTemperatures = {},
): Command {
	// Older single-nozzle firmware calls its only external spool 254, while
	// newer firmware uses 254 for the left one. The bare id works for both.
	if (tray === 254) return changeFilament({ target: 254 }, temperatures);
	const { unit, slot } = typeof tray === "number" ? trayLocation(tray) : tray;
	let target = unit;
	if (isExternal(unit)) target = 254;
	else if (unit < 16) target = trayId({ unit, slot });
	return changeFilament({ target, ams_id: unit, slot_id: slot }, temperatures);
}

/**
 * Unloads the filament that's in the nozzle.
 *
 * @param unit - The AMS unit it came from. Defaults to an external spool.
 */
export function unloadFilament(
	unit = 255,
	temperatures: FilamentChangeTemperatures = {},
): Command {
	return changeFilament(
		{ target: 255, ams_id: unit, slot_id: 255 },
		temperatures,
	);
}

/**
 * Answers the printer when a filament change needs you: `resume` tries the
 * step again, `done` confirms that filament came out of the nozzle, and
 * `abort` gives up.
 */
export type AmsControlAction = "resume" | "reset" | "pause" | "done" | "abort";

/** Controls the AMS after an AMS-related stop. */
export function amsControl(action: AmsControlAction): Command {
	return { print: { command: "ams_control", param: action } };
}

/** Reads the RFID tag of the spool in an AMS tray again. */
export function readTrayTag({ unit, slot }: TrayLocation): Command {
	return { print: { command: "ams_get_rfid", ams_id: unit, slot_id: slot } };
}

/** A drying program for {@link startDrying}. */
export interface DryingOptions {
	/** In °C, from 45 up to 65 on the AMS 2 Pro and 85 on other units. */
	temperature: number;
	/** 1 to 24. */
	hours: number;
	/** Turn the spools while drying. Unload them from the nozzle first. */
	rotateSpools?: boolean;
}

/** Starts drying the filament in an AMS that can heat. */
export function startDrying(unit: number, options: DryingOptions): Command {
	const { temperature: celsius, hours } = options;
	if (!Number.isFinite(celsius) || celsius < 45 || celsius > 85) {
		throw invalid(
			`Drying temperature must be between 45 and 85 °C; got ${celsius}.`,
		);
	}
	if (!Number.isInteger(hours) || hours < 1 || hours > 24) {
		throw invalid(
			`Drying time must be a whole number of hours from 1 to 24; got ${hours}.`,
		);
	}
	return {
		print: {
			command: "ams_filament_drying",
			ams_id: unit,
			zone_id: 0,
			mode: 1,
			filament: "",
			temp: Math.round(celsius),
			duration: hours,
			humidity: 0,
			rotate_tray: options.rotateSpools ?? false,
			// The printer ignores the command if this is below 45.
			cooling_temp: 45,
			close_power_conflict: false,
		},
	};
}

/** Stops drying. */
export function stopDrying(unit: number): Command {
	return {
		print: {
			command: "ams_filament_drying",
			ams_id: unit,
			mode: 0,
			filament: "",
			temp: 0,
			duration: 0,
			humidity: 0,
			rotate_tray: false,
			cooling_temp: 0,
			close_power_conflict: false,
		},
	};
}

/**
 * Moves the hotend rack. On the H2C, `a` and `b` raise either row; the
 * other models move the whole rack `up` or `down`.
 */
export function moveHotendRack(
	position: "up" | "down" | "a" | "b" | "center",
): Command {
	const actions = { center: 0, up: 1, a: 1, down: 2, b: 2 };
	return {
		print: {
			command: "nozzle_holder_ctrl",
			action: pick(actions, position, "Rack position"),
		},
	};
}

/** Sounds or silences the buzzer on H2 series printers. */
export function setBuzzer(mode: "silent" | "alarm" | "beeping"): Command {
	const modes = { silent: 0, alarm: 1, beeping: 2 };
	return {
		print: {
			command: "buzzer_ctrl",
			mode: pick(modes, mode, "Buzzer mode"),
			reason: "",
		},
	};
}

function onOff(enabled: boolean): "enable" | "disable" {
	return enabled ? "enable" : "disable";
}

/** Turns recording video of prints on or off. */
export function setRecording(enabled: boolean): Command {
	return { camera: { command: "ipcam_record_set", control: onOff(enabled) } };
}

/** Turns timelapses on or off for the current print. */
export function setTimelapse(enabled: boolean): Command {
	return { camera: { command: "ipcam_timelapse", control: onOff(enabled) } };
}

/** Sets the camera resolution, e.g. `"720p"` or `"1080p"`. */
export function setCameraResolution(resolution: string): Command {
	return { camera: { command: "ipcam_resolution_set", resolution } };
}

/** Picks the camera the live view shows, on models with several. */
export function switchCamera(camera: CameraName): Command {
	return {
		camera: {
			command: "change_liveview_cam_idx",
			camera_id: pick(CAMERA_IDS, camera, "Camera"),
			// Firmware expects the name of an app it knows here.
			peer_name: "studio",
			version: 1,
		},
	};
}

/** Settings to change with {@link updateSettings}. */
export type SettingsUpdate = {
	[K in keyof PrinterSettings]?: NonNullable<PrinterSettings[K]>;
};

/** Settings sent as a field of `print_option`. */
const PRINT_OPTIONS = {
	promptSound: "sound_enable",
	autoRefill: "auto_switch_filament",
	filamentTangleDetection: "filament_tangle_detect",
	nozzleBlobDetection: "nozzle_blob_detect",
} as const;

/** Settings the camera's detection modules handle. */
const DETECTORS = {
	aiMonitoring: "printing_monitor",
	spaghettiDetection: "spaghetti_detector",
	purgePileupDetection: "pileup_detector",
	nozzleClumpingDetection: "clump_detector",
	airPrintingDetection: "airprint_detector",
	firstLayerInspection: "first_layer_inspector",
	buildPlateDetection: "buildplate_marker_detector",
	plateAlignmentDetection: "plate_offset_switch",
	foreignObjectDetection: "fod_check",
	displacementDetection: "model_movement_check",
} as const;

const DOOR_ACTIONS = { off: 0, warn: 1, pause: 2, slow_down: 3 };

function detector(module: string, value: boolean | string): Command {
	const enabled = value !== false && value !== "off";
	const level = typeof value === "string" && enabled && value !== "on";
	return {
		xcam: {
			command: "xcam_control_set",
			module_name: module,
			control: enabled,
			// Older firmware reads these two instead.
			enable: enabled,
			print_halt: true,
			...(level ? { halt_print_sensitivity: value } : {}),
		},
	};
}

/**
 * Builds the commands that change printer settings. There can be several,
 * because each group of settings has its own.
 *
 * @param current - The settings now, from {@link PrinterStatus.settings}. The
 *   AMS options are always sent together, so the ones you don't change are
 *   filled in from here.
 */
export function updateSettings(
	model: ModelInfo,
	changes: SettingsUpdate,
	current: Partial<PrinterSettings> = {},
): Command[] {
	const result: Command[] = [];
	const option = (fields: Record<string, unknown>) =>
		result.push({ print: { command: "print_option", ...fields } });

	for (const [key, field] of Object.entries(PRINT_OPTIONS)) {
		const value = changes[key as keyof typeof PRINT_OPTIONS];
		if (value !== undefined) option({ [field]: value });
	}
	if (changes.stepLossRecovery !== undefined) {
		option({
			option: changes.stepLossRecovery ? 1 : 0,
			auto_recovery: changes.stepLossRecovery,
		});
	}

	const ams = ["readTagOnInsert", "readTagsOnStartup", "estimateRemaining"];
	if (ams.some((key) => changes[key as keyof SettingsUpdate] !== undefined)) {
		const merged = { ...current, ...changes };
		result.push({
			print: {
				command: "ams_user_setting",
				ams_id: -1,
				tray_read_option: merged.readTagOnInsert ?? false,
				startup_read_option: merged.readTagsOnStartup ?? false,
				calibrate_remain_flag: merged.estimateRemaining ?? false,
			},
		});
	}

	for (const [key, module] of Object.entries(DETECTORS)) {
		const value = changes[key as keyof typeof DETECTORS];
		if (value === undefined) continue;
		if (key === "airPrintingDetection" && model.series === "A") {
			option({ air_print_detect: value !== "off" });
		} else {
			result.push(detector(module, value));
		}
	}

	if (changes.doorOpenAction !== undefined) {
		result.push({
			system: {
				command: "set_door_stat",
				config: pick(DOOR_ACTIONS, changes.doorOpenAction, "Door action"),
			},
		});
	}
	if (result.length === 0) throw invalid("Pass at least one setting.");
	return result;
}

/** What a tray holds, for {@link setTrayFilament}. */
export interface TrayFilament {
	/** Material, e.g. `"PLA"`. */
	material: string;
	/** Color as `RRGGBB`, `RRGGBBAA`, or with a leading `#`. */
	color: string;
	/** Nozzle temperature range in °C. */
	minTemperature: number;
	maxTemperature: number;
	/**
	 * Bambu filament preset id (e.g. `"GFA00"` for Bambu PLA Basic). Defaults
	 * to the generic preset for common materials.
	 */
	filamentId?: string;
}

const GENERIC_FILAMENT_IDS: Record<string, string> = {
	PLA: "GFL99",
	PETG: "GFG99",
	ABS: "GFB99",
	ASA: "GFB98",
	PC: "GFC99",
	TPU: "GFU99",
	PVA: "GFS99",
	PA: "GFN99",
};

/**
 * Tells the printer what filament is in a tray, the same as editing the slot
 * on the touchscreen. Only works while the printer is idle.
 *
 * @param tray - `{ unit, slot }` for an AMS tray, or `"external"` for the
 *   spool holder. On dual-nozzle printers, use `{ external: 254 }` (left) or
 *   `{ external: 255 }` (right).
 */
export function setTrayFilament(
	tray: TrayLocation | "external" | { external: 254 | 255 },
	filament: TrayFilament,
): Command {
	const hex = filament.color.replace(/^#/, "").toUpperCase();
	if (!/^[0-9A-F]{6}([0-9A-F]{2})?$/.test(hex)) {
		throw invalid(
			`Color must be RRGGBB or RRGGBBAA hex; got "${filament.color}".`,
		);
	}
	const material = filament.material.toUpperCase();
	let location: TrayLocation;
	if (tray === "external") location = { unit: 255, slot: 0 };
	else if ("external" in tray) location = { unit: tray.external, slot: 0 };
	else location = tray;
	const { unit, slot } = location;
	return {
		print: {
			command: "ams_filament_setting",
			ams_id: unit,
			slot_id: slot,
			// For external spools the unit says which one, and this is always 254.
			tray_id: isExternal(unit) ? 254 : slot,
			tray_info_idx:
				filament.filamentId ?? GENERIC_FILAMENT_IDS[material] ?? "",
			tray_color: hex.length === 6 ? `${hex}FF` : hex,
			nozzle_temp_min: Math.round(filament.minTemperature),
			nozzle_temp_max: Math.round(filament.maxTemperature),
			tray_type: material,
			setting_id: "",
		},
	};
}

/**
 * Goes back to the default pressure advance for the filament in a tray. The
 * printer otherwise keeps using the value from the tray's previous filament.
 */
export function resetPressureAdvance(
	{ unit, slot }: TrayLocation,
	filamentId: string,
	nozzleDiameter = 0.4,
): Command {
	return {
		print: {
			command: "extrusion_cali_sel",
			tray_id: trayId({ unit, slot }),
			ams_id: unit,
			slot_id: slot,
			cali_idx: -1,
			filament_id: filamentId,
			nozzle_diameter: nozzleDiameter.toFixed(1),
		},
	};
}

/** Options for {@link printFile}. */
export interface PrintOptions {
	/**
	 * Path of a sliced `.3mf` on the printer's storage, as you uploaded it
	 * (e.g. `"/benchy.3mf"` or `"jobs/benchy.3mf"`).
	 */
	file: string;
	/** Plate number inside the 3MF, starting at 1. Defaults to 1. */
	plate?: number;
	/** Job name shown on the printer. Defaults to the file name without its extension. */
	name?: string;
	/**
	 * Which tray feeds each filament in the project: `amsMapping[i]` is the
	 * tray id ({@link TrayStatus.id}), or its unit and slot, for the slicer's
	 * filament `i + 1`. Use -1 for filaments the plate doesn't use.
	 */
	amsMapping?: readonly (number | TrayLocation)[];
	/**
	 * Print from the AMS. Defaults to `true` when `amsMapping` contains a real
	 * AMS tray. `BambuPrinter.print()` also defaults it to `true` when an AMS
	 * is attached.
	 */
	useAms?: boolean;
	/** Defaults to `"auto"`. */
	bedType?: BedType;
	/** Defaults to `true`. */
	bedLeveling?: boolean;
	/** Defaults to `true`. */
	flowCalibration?: boolean;
	/** Defaults to `true`. */
	vibrationCalibration?: boolean;
	/** Defaults to `true`. */
	layerInspect?: boolean;
	/** Defaults to `false`. */
	timelapse?: boolean;
	/** Lowercase hex MD5 of the plate's G-code. Usually not needed. */
	md5?: string;
	/** Extra fields merged into the payload as-is, for options this library doesn't cover. */
	extra?: Record<string, unknown>;
}

function printUrl(model: ModelInfo, path: string): string {
	const relative = path.replace(/^\/+/, "");
	switch (model.printUrlScheme) {
		case "sdcard":
			return `file:///sdcard/${relative}`;
		case "usb":
			return `file:///media/usb0/${relative}`;
		case "ftp":
			return `ftp:///${relative}`;
	}
}

function amsMapping2(mapping: readonly (number | TrayLocation)[]) {
	return mapping.map((tray) => {
		if (typeof tray === "number" && tray < 0) {
			return { ams_id: 255, slot_id: 255 };
		}
		const { unit, slot } = typeof tray === "number" ? trayLocation(tray) : tray;
		return { ams_id: unit, slot_id: slot };
	});
}

/**
 * Starts printing a sliced 3MF that's already on the printer's storage.
 *
 * The command depends on the model: the file URL scheme differs between
 * SD-card, USB, and newer FTP-based firmware, and dual-nozzle and newer
 * printers expect an extra `ams_mapping2` field.
 */
export function printFile(model: ModelInfo, options: PrintOptions): Command {
	const plate = options.plate ?? 1;
	if (!Number.isInteger(plate) || plate < 1) {
		throw invalid(`Plate must be a whole number of at least 1; got ${plate}.`);
	}
	if (!options.file.trim()) throw invalid("File path must not be empty.");

	const fileName = options.file.split("/").pop() ?? options.file;
	const name =
		options.name ?? fileName.replace(/(\.gcode)?\.3mf$|\.gcode$/i, "");
	const mapping = options.amsMapping?.map((tray) => {
		const id = typeof tray === "number" ? tray : trayId(tray);
		return isExternal(id) ? -1 : id;
	});
	const useAms = options.useAms ?? mapping?.some((tray) => tray >= 0) ?? false;
	const needsMapping2 = model.nozzles > 1 || model.printUrlScheme === "ftp";

	return {
		print: {
			command: "project_file",
			param: `Metadata/plate_${plate}.gcode`,
			url: printUrl(model, options.file),
			file: fileName,
			subtask_name: name,
			// Bambu Studio sends this placeholder for LAN prints without a hash.
			md5: options.md5 ?? "from_sd_card",
			project_id: "0",
			profile_id: "0",
			task_id: "0",
			subtask_id: "0",
			bed_type: options.bedType ?? "auto",
			bed_leveling: options.bedLeveling ?? true,
			flow_cali: options.flowCalibration ?? true,
			// Newer models read these instead, and calibrate when they're missing.
			auto_bed_leveling: (options.bedLeveling ?? true) ? 1 : 0,
			extrude_cali_flag: (options.flowCalibration ?? true) ? 1 : 0,
			vibration_cali: options.vibrationCalibration ?? true,
			layer_inspect: options.layerInspect ?? true,
			timelapse: options.timelapse ?? false,
			use_ams: useAms,
			...(mapping ? { ams_mapping: mapping } : {}),
			...(options.amsMapping && needsMapping2
				? { ams_mapping2: amsMapping2(options.amsMapping) }
				: {}),
			...options.extra,
		},
	};
}
