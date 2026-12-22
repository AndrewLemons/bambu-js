/**
 * Helpers for reading the loosely typed values in printer reports. Firmware
 * sends numbers as strings, packs several values into one word, and changes
 * types between versions, so every helper accepts `unknown`.
 */

export function num(value: unknown): number | null {
	if (typeof value === "string" ? value.trim() === "" : value == null) {
		return null;
	}
	if (typeof value !== "number" && typeof value !== "string") return null;
	const n = Number(value);
	return Number.isFinite(n) ? n : null;
}

export function str(value: unknown): string | null {
	return typeof value === "string" && value.length > 0 ? value : null;
}

/** Returns `value` if it's an array, otherwise an empty one. */
export function list<T>(value: readonly T[] | unknown): readonly T[] {
	return Array.isArray(value) ? value : [];
}

/**
 * Reads bits from a hex string or a number, or returns `null` if there's
 * nothing to read. The strings can be longer than 53 bits, and the numbers
 * can be negative because firmware sends them as signed 32-bit integers.
 */
export function bits(value: unknown, start: number, count = 1): number | null {
	let word: bigint;
	if (typeof value === "number" && Number.isInteger(value)) {
		word = BigInt(value);
	} else if (typeof value === "string" && /^[0-9a-f]+$/i.test(value)) {
		word = BigInt(`0x${value}`);
	} else {
		return null;
	}
	return Number((word >> BigInt(start)) & ((1n << BigInt(count)) - 1n));
}

/** Reads one bit as a boolean; see {@link bits}. */
export function flag(value: unknown, bit: number): boolean | null {
	const read = bits(value, bit);
	return read === null ? null : read === 1;
}

/** Splits a packed `(target << 16) | current` temperature word. */
export function unpackTemperature(value: unknown): {
	current: number | null;
	target: number | null;
} {
	return { current: bits(value, 0, 16), target: bits(value, 16, 16) };
}

/** Normalizes `RRGGBB[AA]` to `#RRGGBBAA`. Fully transparent black means unknown. */
export function color(value: unknown): string | null {
	const s = str(value)?.toUpperCase();
	if (!s || !/^[0-9A-F]{6}([0-9A-F]{2})?$/.test(s)) return null;
	const full = s.length === 6 ? `${s}FF` : s;
	return full === "00000000" ? null : `#${full}`;
}
