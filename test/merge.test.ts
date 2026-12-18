import { describe, expect, it } from "vitest";
import { isStatusReport, mergeReport } from "../src/state/merge";

describe("mergeReport", () => {
	it("merges nested objects and keeps untouched fields", () => {
		const merged = mergeReport(
			{
				bed_temper: 20,
				ipcam: { timelapse: "enable", ipcam_record: "enable" },
			},
			{ bed_temper: 60, ipcam: { timelapse: "disable" } },
		);
		expect(merged).toEqual({
			bed_temper: 60,
			ipcam: { timelapse: "disable", ipcam_record: "enable" },
		});
	});

	it("replaces arrays whole", () => {
		const merged = mergeReport(
			{
				hms: [
					{ attr: 1, code: 1 },
					{ attr: 2, code: 2 },
				],
			},
			{ hms: [] },
		);
		expect(merged.hms).toEqual([]);
	});

	it("doesn't modify its inputs", () => {
		const previous = { upload: { status: "idle" } };
		const patch = { upload: { progress: 5 } };
		mergeReport(previous, patch);
		expect(previous).toEqual({ upload: { status: "idle" } });
		expect(patch).toEqual({ upload: { progress: 5 } });
	});

	it("ignores undefined values", () => {
		expect(mergeReport({ mc_percent: 4 }, { mc_percent: undefined })).toEqual({
			mc_percent: 4,
		});
	});
});

describe("isStatusReport", () => {
	it("accepts telemetry and rejects command replies", () => {
		expect(isStatusReport({ command: "push_status" })).toBe(true);
		expect(isStatusReport({ bed_temper: 1 })).toBe(true);
		expect(
			isStatusReport({ command: "project_file", gcode_state: "RUNNING" }),
		).toBe(false);
	});
});
