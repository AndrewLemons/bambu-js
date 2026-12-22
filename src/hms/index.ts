import type { ModelInfo } from "../models";
import { HMS_MESSAGES, PRINT_ERROR_MESSAGES } from "./messages.generated";

export { HMS_CATALOG_VERSION } from "./messages.generated";

/**
 * How serious an HMS alert is, taken from the third group of its code.
 *
 * - `fatal`: the print can't continue.
 * - `serious`: the print is paused until you act.
 * - `common`: a warning; printing usually continues.
 * - `info`: informational.
 */
export type HmsSeverity = "fatal" | "serious" | "common" | "info" | "unknown";

/** The part of the printer an HMS alert came from. */
export type HmsComponent =
	| "motion_controller"
	| "mainboard"
	| "ams"
	| "toolhead"
	| "camera"
	| "air_purifier"
	| "unknown";

/** A decoded Health Management System alert. */
export interface HmsAlert {
	/** Code in the `XXXX-XXXX-XXXX-XXXX` form shown in Bambu Studio and the wiki. */
	code: string;
	severity: HmsSeverity;
	/** The module the alert came from, e.g. `"0300"` for the motion controller or `"07xx"`/`"18xx"` for AMS units. */
	module: string;
	/** The part of the printer behind {@link module}. */
	component: HmsComponent;
	/** Human-readable description, if the code is in the bundled catalog. */
	message: string | undefined;
	/**
	 * Link to Bambu Lab's troubleshooting page. It opens the page for the
	 * printer's model if the alert came from `printer.status`.
	 */
	url: string;
	/** The raw `attr` and `code` values from the report. */
	raw: { attr: number; code: number };
}

const SEVERITY_BY_LEVEL: Record<string, HmsSeverity> = {
	"0001": "fatal",
	"0002": "serious",
	"0003": "common",
	"0004": "info",
};

const COMPONENTS: Record<string, HmsComponent> = {
	"03": "motion_controller",
	"05": "mainboard",
	"07": "ams",
	"08": "toolhead",
	"0C": "camera",
	// AMS HT units use their own number.
	"18": "ams",
	"29": "air_purifier",
};

function hex(value: number, width: number): string {
	return (value >>> 0).toString(16).toUpperCase().padStart(width, "0");
}

function normalize(code: string): string {
	return code.replace(/[^0-9a-fA-F]/g, "").toUpperCase();
}

function group(code: string): string {
	return code.match(/.{1,4}/g)?.join("-") ?? code;
}

/**
 * Builds the `XXXX-XXXX-XXXX-XXXX` code from the `attr` and `code` numbers in
 * a report's `hms` array.
 *
 * @example
 * ```ts
 * formatHmsCode(0x03000100, 0x00010003); // => "0300-0100-0001-0003"
 * ```
 */
export function formatHmsCode(attr: number, code: number): string {
	return group(hex(attr, 8) + hex(code, 8));
}

/**
 * Looks up the message for an HMS code. Accepts the dashed form
 * (`0300-0100-0001-0003`), the underscore form used in wiki URLs, or 16 bare
 * hex digits. Returns `undefined` for unknown codes.
 */
export function describeHms(code: string): string | undefined {
	return HMS_MESSAGES[normalize(code)];
}

function wikiUrl(code: string, model: ModelInfo | undefined): string {
	const url = new URL("https://e.bambulab.com/index.php");
	url.searchParams.set("e", normalize(code));
	// The site picks the page by the three-character prefix that every serial
	// number of a model shares.
	const [prefix] = model?.serialPrefixes ?? [];
	if (prefix) url.searchParams.set("d", prefix);
	url.searchParams.set("s", "device_hms");
	url.searchParams.set("lang", "en");
	return url.href;
}

/**
 * Decodes one entry from a report's `hms` array. Pass the printer's model to
 * get a link to the troubleshooting page for that model.
 */
export function decodeHms(
	entry: { attr: number; code: number },
	model?: ModelInfo,
): HmsAlert {
	const code = formatHmsCode(entry.attr, entry.code);
	const [module = "", , level = ""] = code.split("-");
	return {
		code,
		severity: SEVERITY_BY_LEVEL[level] ?? "unknown",
		module,
		component: COMPONENTS[module.slice(0, 2)] ?? "unknown",
		message: describeHms(code),
		url: wikiUrl(code, model),
		raw: { attr: entry.attr, code: entry.code },
	};
}

/**
 * Formats a report's `print_error` number as `XXXX-XXXX`, the form Bambu
 * Studio shows. Returns `undefined` for 0, which means no error.
 */
export function formatPrintError(printError: number): string | undefined {
	if (!printError) return undefined;
	return group(hex(printError, 8));
}

/** Looks up the message for a `print_error` code (`XXXX-XXXX` or 8 hex digits). */
export function describePrintError(code: string | number): string | undefined {
	const key = typeof code === "number" ? hex(code, 8) : normalize(code);
	return PRINT_ERROR_MESSAGES[key];
}
