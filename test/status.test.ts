import { describe, expect, it } from "vitest";
import { models } from "../src/models";
import { parseStatus } from "../src/state/status";
import { DEFAULT_STATE } from "./support/fake-printer";

describe("parseStatus", () => {
	it("handles an empty report", () => {
		const status = parseStatus({}, models.P1S);
		expect(status.state).toBe("unknown");
		expect(status.job.progress).toBe(0);
		expect(status.nozzles).toHaveLength(1);
		expect(status.nozzles[0]?.temperature).toEqual({
			current: null,
			target: null,
		});
		expect(status.ams.units).toEqual([]);
	});

	it("normalizes a P1S report", () => {
		const status = parseStatus(
			{
				...DEFAULT_STATE,
				gcode_state: "RUNNING",
				mc_percent: 42,
				mc_remaining_time: 61,
				layer_num: 10,
				total_layer_num: 120,
				subtask_name: "benchy",
				gcode_file: "/sdcard/benchy.3mf",
				stg_cur: 0,
				cooling_fan_speed: "15",
				big_fan1_speed: "7",
				spd_lvl: 3,
				spd_mag: 124,
				ams: { ...DEFAULT_STATE.ams, tray_now: "0" },
				hms: [{ attr: 0x03000100, code: 0x00010007 }],
				print_error: 0x07038012,
			},
			models.P1S,
		);
		expect(status).toMatchObject({
			state: "printing",
			gcodeState: "RUNNING",
			stage: { id: 0, name: "Printing" },
			job: {
				name: "benchy",
				file: "/sdcard/benchy.3mf",
				progress: 42,
				remainingMinutes: 61,
				layer: 10,
				totalLayers: 120,
			},
			bed: { current: 22, target: 0 },
			// The P1S has no chamber sensor, so its placeholder value is dropped.
			chamberTemperature: null,
			fans: { partCooling: 100, auxiliary: 50, chamber: 0, heatbreak: 0 },
			speed: { level: "sport", percent: 124 },
			lights: { chamber_light: "off" },
			wifiSignal: -48,
			storageMounted: true,
			camera: { liveview: null, recording: true, timelapse: false },
			printError: { code: "0703-8012" },
		});
		expect(status.nozzles).toEqual([
			{
				id: 0,
				temperature: { current: 24.5, target: 0 },
				diameter: 0.4,
				material: "stainless_steel",
				flow: null,
				active: true,
				tray: 0,
				filamentDetected: null,
			},
		]);
		expect(status.hms[0]?.code).toBe("0300-0100-0001-0007");
	});

	it("normalizes AMS units and trays", () => {
		const { ams } = parseStatus(
			{ ...DEFAULT_STATE, ams: { ...DEFAULT_STATE.ams, tray_now: "0" } },
			models.P1S,
		);
		expect(ams.activeTray).toBe(0);
		expect(ams.units[0]).toMatchObject({
			id: 0,
			type: "ams",
			humidityLevel: 4,
			temperature: 26.1,
			nozzle: null,
		});
		expect(ams.units[0]?.trays[0]).toMatchObject({
			id: 0,
			unit: 0,
			slot: 0,
			empty: false,
			material: "PLA",
			color: "#FF6A13FF",
			colorName: "Orange",
			colors: [],
			name: "PLA Basic",
			filamentId: "GFA00",
			remaining: 80,
			nozzleTemperature: { min: 190, max: 230 },
		});
		expect(ams.units[0]?.trays[1]).toMatchObject({
			id: 1,
			empty: true,
			color: null,
		});
		expect(ams.external).toEqual([
			expect.objectContaining({
				id: 254,
				unit: null,
				material: "PETG",
				color: "#000000FF",
			}),
		]);
	});

	it("reports no active tray when tray_now is 255", () => {
		expect(parseStatus(DEFAULT_STATE, models.P1S).ams.activeTray).toBeNull();
	});

	it("zeroes stale progress while preparing", () => {
		const status = parseStatus(
			{
				gcode_state: "PREPARE",
				mc_percent: 100,
				mc_remaining_time: 0,
				layer_num: 300,
			},
			models.P1S,
		);
		expect(status.state).toBe("preparing");
		expect(status.job).toMatchObject({
			progress: 0,
			remainingMinutes: null,
			layer: null,
		});
	});

	it("maps every gcode_state", () => {
		const cases = {
			IDLE: "idle",
			PREPARE: "preparing",
			SLICING: "preparing",
			RUNNING: "printing",
			PAUSE: "paused",
			FINISH: "finished",
			FAILED: "failed",
			OFFLINE: "offline",
			running: "printing",
			SOMETHING_NEW: "unknown",
		} as const;
		for (const [raw, expected] of Object.entries(cases)) {
			expect(parseStatus({ gcode_state: raw }, models.X1C).state).toBe(
				expected,
			);
		}
	});

	it("unpacks dual-nozzle temperatures and nozzle info on the H2D", () => {
		const pack = (current: number, target: number) => (target << 16) | current;
		const status = parseStatus(
			{
				gcode_state: "RUNNING",
				device: {
					extruder: {
						info: [
							{ id: 1, temp: pack(215, 220) },
							{ id: 0, temp: pack(180, 0) },
						],
					},
					nozzle: {
						info: [
							{ id: 0, diameter: 0.4, type: "HS01" },
							{ id: 1, diameter: 0.6, type: "HH01" },
						],
					},
					bed: { info: { temp: pack(65, 65) } },
					ctc: { info: { temp: pack(38, 0) } },
				},
				ams: {
					ams: [
						{ id: "0", info: "1103", tray: [{ id: "0", tray_type: "PLA" }] },
						{
							id: "128",
							info: "1004",
							tray: [{ id: "0", tray_type: "PA-CF" }],
						},
					],
				},
				vir_slot: [
					{ id: "255", tray_type: "" },
					{ id: "254", tray_type: "TPU" },
				],
				ipcam: { rtsp_url: "disable" },
			},
			models.H2D,
		);
		expect(status.nozzles).toMatchObject([
			{
				id: 0,
				temperature: { current: 180, target: 0 },
				diameter: 0.4,
				material: "hardened_steel",
				flow: "standard",
			},
			{
				id: 1,
				temperature: { current: 215, target: 220 },
				diameter: 0.6,
				material: "hardened_steel",
				flow: "high_flow",
			},
		]);
		expect(status.bed).toEqual({ current: 65, target: 65 });
		expect(status.chamberTemperature).toBe(38);
		expect(status.ams.units.map((u) => [u.id, u.type, u.nozzle])).toEqual([
			[0, "ams_2_pro", 1],
			[128, "ams_ht", 0],
		]);
		expect(status.ams.units[1]?.trays[0]?.id).toBe(128);
		expect(status.ams.external.map((t) => [t.id, t.empty])).toEqual([
			[255, true],
			[254, false],
		]);
		expect(status.camera.liveview).toBe(false);
	});
});
