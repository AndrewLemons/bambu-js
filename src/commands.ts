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
import type { LightNode, ModelInfo } from "./models";
import type { LightMode, SpeedLevel } from "./state/status";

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

/** Fans that can be set with {@link setFan}. */
export type FanName = "partCooling" | "auxiliary" | "chamber";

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
};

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

/** Sets the nozzle target temperature in °C (`M104`). */
export function setNozzleTemperature(celsius: number): Command {
	return gcode(`M104 S${temperature(celsius, "Nozzle temperature")}`);
}

/** Sets the bed target temperature in °C (`M140`). */
export function setBedTemperature(celsius: number): Command {
	return gcode(`M140 S${temperature(celsius, "Bed temperature")}`);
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

/** Skips objects in the current print, by the ids the slicer gave them. */
export function skipObjects(ids: readonly number[]): Command {
	if (ids.length === 0) throw invalid("Pass at least one object id to skip.");
	return { print: { command: "skip_objects", obj_list: [...ids] } };
}

/**
 * Loads filament from a tray into the nozzle.
 *
 * @param trayId - Tray id as in {@link TrayStatus.id}: `unit * 4 + slot` for
 *   AMS units, the unit id for AMS HT, or 254/255 for an external spool.
 */
export function loadFilament(
	trayId: number,
	temperatures: { current?: number; target?: number } = {},
): Command {
	return {
		print: {
			command: "ams_change_filament",
			target: trayId,
			curr_temp: temperatures.current ?? 220,
			tar_temp: temperatures.target ?? 220,
		},
	};
}

/** Unloads the filament that's in the nozzle. */
export function unloadFilament(): Command {
	return loadFilament(255);
}

/** Resumes, resets, or pauses the AMS after an AMS-related stop. */
export function amsControl(action: "resume" | "reset" | "pause"): Command {
	return { print: { command: "ams_control", param: action } };
}

/** What a tray holds, for {@link setTrayFilament}. */
export interface TrayFilament {
	/** Material, e.g. `"PLA"`. */
	material: string;
	/** Colour as `RRGGBB`, `RRGGBBAA`, or with a leading `#`. */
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
	tray: { unit: number; slot: number } | "external" | { external: 254 | 255 },
	filament: TrayFilament,
): Command {
	const hex = filament.color.replace(/^#/, "").toUpperCase();
	if (!/^[0-9A-F]{6}([0-9A-F]{2})?$/.test(hex)) {
		throw invalid(
			`Colour must be RRGGBB or RRGGBBAA hex; got "${filament.color}".`,
		);
	}
	const material = filament.material.toUpperCase();
	let location: Record<string, number>;
	if (tray === "external") {
		location = { ams_id: 255, tray_id: 254, slot_id: 0 };
	} else if ("external" in tray) {
		location = { ams_id: tray.external, tray_id: tray.external, slot_id: 0 };
	} else {
		location = { ams_id: tray.unit, tray_id: tray.slot, slot_id: tray.slot };
	}
	return {
		print: {
			command: "ams_filament_setting",
			...location,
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
	 * tray id ({@link TrayStatus.id}) for the slicer's filament `i + 1`. Use
	 * -1 for filaments the plate doesn't use.
	 */
	amsMapping?: readonly number[];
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

function amsMapping2(mapping: readonly number[]) {
	return mapping.map((tray) => {
		if (tray === 254 || tray === 255) return { ams_id: tray, slot_id: 0 };
		if (tray < 0) return { ams_id: 255, slot_id: 255 };
		if (tray >= 128) return { ams_id: tray, slot_id: 0 };
		return { ams_id: Math.floor(tray / 4), slot_id: tray % 4 };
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
	const mapping = options.amsMapping?.map((tray) => (tray >= 254 ? -1 : tray));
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
