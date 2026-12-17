/**
 * Names for the `stg_cur` stage ids the printer reports while it works,
 * matching the wording Bambu Studio uses.
 */
export const STAGE_NAMES: Readonly<Record<number, string>> = {
	[-1]: "Idle",
	0: "Printing",
	1: "Auto bed leveling",
	2: "Heatbed preheating",
	3: "Vibration compensation",
	4: "Changing filament",
	5: "M400 pause",
	6: "Paused: filament ran out",
	7: "Heating hotend",
	8: "Calibrating extrusion",
	9: "Scanning bed surface",
	10: "Inspecting first layer",
	11: "Identifying build plate type",
	12: "Calibrating micro lidar",
	13: "Homing toolhead",
	14: "Cleaning nozzle tip",
	15: "Checking extruder temperature",
	16: "Paused by user",
	17: "Paused: front cover fell off",
	18: "Calibrating micro lidar",
	19: "Calibrating extrusion flow",
	20: "Paused: nozzle temperature malfunction",
	21: "Paused: heatbed temperature malfunction",
	22: "Unloading filament",
	23: "Paused: skipped step",
	24: "Loading filament",
	25: "Calibrating motor noise",
	26: "Paused: AMS lost",
	27: "Paused: heatbreak fan too slow",
	28: "Paused: chamber temperature control error",
	29: "Cooling chamber",
	30: "Paused by G-code",
	31: "Motor noise showoff",
	32: "Paused: filament covering nozzle",
	33: "Paused: cutter error",
	34: "Paused: first layer error",
	35: "Paused: nozzle clog",
	255: "Idle",
};

/** Returns the display name for a stage id, or `undefined` if it isn't known. */
export function stageName(id: number): string | undefined {
	return STAGE_NAMES[id];
}
