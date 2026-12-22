import { bits } from "./values";

/** Where a tray physically is. */
export interface TrayLocation {
	/** AMS unit id, or 254/255 for an external spool holder. */
	unit: number;
	/** Slot within the unit, starting at 0. Always 0 for an external spool. */
	slot: number;
}

// Unit ids the firmware reserves for particular hardware.
const A2L_LITE_UNIT = 16;
const AMS_3H_UNIT = 32;
const AMS_3P_UNIT = 33;
const FIRST_HT_UNIT = 128;
/**
 * External spool holders count down from 255. The H3C has the most: one for
 * each of its nine hotends.
 */
const FIRST_EXTERNAL = 247;

// Where each of those units starts in the flat tray numbering.
const HT_BASE = 16;
const A2L_LITE_BASE = 24;
const AMS_3H_BASE = 28;
const AMS_3P_BASE = 37;

/** Returns `true` if a unit or tray id belongs to an external spool holder. */
export function isExternal(id: number): boolean {
	return id >= FIRST_EXTERNAL && id <= 255;
}

/**
 * Returns the id commands use for a tray, given its unit and slot.
 *
 * Ids are `unit * 4 + slot` for four-slot units, the unit id for an AMS HT,
 * 24-27 for the A2L's AMS Lite, 28-36 for the H3C's AMS, 37-43 for the P3C's
 * AMS, and the holder's own id for external spools.
 */
export function trayId({ unit, slot }: TrayLocation): number {
	if (unit >= FIRST_HT_UNIT) return unit;
	if (unit > AMS_3H_UNIT) return AMS_3P_BASE + slot;
	if (unit === AMS_3H_UNIT) return AMS_3H_BASE + slot;
	if (unit >= A2L_LITE_UNIT) return A2L_LITE_BASE + slot;
	return unit * 4 + slot;
}

/** The reverse of {@link trayId}: finds the unit and slot behind a tray id. */
export function trayLocation(id: number): TrayLocation {
	if (id >= FIRST_HT_UNIT) return { unit: id, slot: 0 };
	if (id >= AMS_3P_BASE) return { unit: AMS_3P_UNIT, slot: id - AMS_3P_BASE };
	if (id >= AMS_3H_BASE) return { unit: AMS_3H_UNIT, slot: id - AMS_3H_BASE };
	if (id >= A2L_LITE_BASE) {
		return { unit: A2L_LITE_UNIT, slot: id - A2L_LITE_BASE };
	}
	return { unit: Math.floor(id / 4), slot: id % 4 };
}

/**
 * The bit for a tray in fields like `tray_exist_bits`. It matches the tray
 * id, except that AMS HT units sit at 16-23.
 */
export function trayBit(location: TrayLocation): number {
	return location.unit >= FIRST_HT_UNIT
		? HT_BASE + (location.unit - FIRST_HT_UNIT)
		: trayId(location);
}

/**
 * Decodes a `(unit << 8) | slot` word, as in an extruder's `snow` field.
 * Returns `null` when it says no tray is selected.
 */
export function unpackTray(value: unknown): number | null {
	const slot = bits(value, 0, 8);
	const unit = bits(value, 8, 8);
	if (slot === null || unit === null || slot === 0xff) return null;
	return trayId({ unit, slot });
}
