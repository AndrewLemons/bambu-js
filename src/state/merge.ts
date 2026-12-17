import type { PrintReport } from "./report";

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return (
		typeof value === "object" &&
		value !== null &&
		!Array.isArray(value) &&
		Object.getPrototypeOf(value) === Object.prototype
	);
}

function deepMerge(
	base: Record<string, unknown>,
	patch: Record<string, unknown>,
): Record<string, unknown> {
	const result: Record<string, unknown> = { ...base };
	for (const [key, value] of Object.entries(patch)) {
		if (value === undefined) continue;
		const existing = result[key];
		result[key] =
			isPlainObject(existing) && isPlainObject(value)
				? deepMerge(existing, value)
				: value;
	}
	return result;
}

/**
 * Applies a status report to the previous state and returns a new object.
 *
 * Nested objects merge field by field. Arrays (AMS units, HMS alerts, lights)
 * are replaced whole, because printers always resend the complete list. The
 * inputs aren't modified, so you can compare the old and new state.
 *
 * @example
 * ```ts
 * mergeReport({ bed_temper: 20, nozzle_temper: 25 }, { bed_temper: 60 });
 * // => { bed_temper: 60, nozzle_temper: 25 }
 * ```
 */
export function mergeReport(
	previous: PrintReport,
	patch: PrintReport,
): PrintReport {
	return deepMerge(previous, patch) as PrintReport;
}

/**
 * Returns `true` if a `print` message is telemetry rather than a reply to a
 * command. Command replies echo request fields (sometimes including a
 * misleading `gcode_state`), so they mustn't be merged into state.
 */
export function isStatusReport(report: PrintReport): boolean {
	return report.command === undefined || report.command === "push_status";
}
