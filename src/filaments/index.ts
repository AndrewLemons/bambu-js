import { FILAMENT_COLORS, FILAMENT_NAMES } from "./catalog.generated";

/**
 * Looks up the name of a Bambu filament preset, e.g. `"GFA00"` is
 * `"Bambu PLA Basic"`. Returns `undefined` for unknown ids and for presets
 * the user made themselves.
 */
export function filamentName(filamentId: string): string | undefined {
	return Object.hasOwn(FILAMENT_NAMES, filamentId)
		? FILAMENT_NAMES[filamentId]
		: undefined;
}

function colorKey(colors: readonly string[]): string {
	return colors
		.map((color) => {
			const hex = color.replace(/^#/, "").toUpperCase();
			return hex.length === 6 ? `${hex}FF` : hex;
		})
		.sort()
		.join(",");
}

/** Newer firmware pads color codes with zeros: `K1` and `K01` are the same. */
function normalizeCode(code: string): string {
	return code.replace(/([A-Z])0+(?=\d)/g, "$1");
}

/**
 * Looks up Bambu Lab's name for a filament color, e.g. `"Jade White"`.
 *
 * @param filamentId - Preset id, e.g. `"GFA00"`.
 * @param colors - The filament's color or colors, as `RRGGBB` or `RRGGBBAA`
 *   with or without a `#`.
 * @param tagName - The spool's `tray_id_name`, e.g. `"A00-W1"`. Bambu Lab has
 *   revised some colors, and this identifies spools that carry the old value.
 */
export function filamentColorName(
	filamentId: string,
	colors: string | readonly string[],
	tagName?: string,
): string | undefined {
	if (!Object.hasOwn(FILAMENT_COLORS, filamentId)) return undefined;
	const entries = FILAMENT_COLORS[filamentId] ?? [];
	const wanted = colorKey(typeof colors === "string" ? [colors] : colors);
	const exact = entries.find(([, hex]) => colorKey(hex.split(",")) === wanted);
	if (exact) return exact[2];

	const tag = tagName?.match(/^([A-Z]+\d+)-([A-Z]+\d+)$/);
	if (!tag?.[2] || filamentId !== `GF${tag[1]}`) return undefined;
	const code = normalizeCode(tag[2]);
	return entries.find(([entry]) => normalizeCode(entry) === code)?.[2];
}
