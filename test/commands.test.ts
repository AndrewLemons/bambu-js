import { describe, expect, it } from "vitest";
import * as commands from "../src/commands";
import { models } from "../src/models";

describe("commands", () => {
	it("builds basic print control payloads", () => {
		expect(commands.pause()).toEqual({
			print: { command: "pause", param: "" },
		});
		expect(commands.resume()).toEqual({
			print: { command: "resume", param: "" },
		});
		expect(commands.stop()).toEqual({ print: { command: "stop", param: "" } });
		expect(commands.pushAll()).toEqual({
			pushing: { command: "pushall", version: 1, push_target: 1 },
		});
	});

	it("maps speed presets", () => {
		expect(commands.setSpeed("ludicrous").print?.param).toBe("4");
		expect(() => commands.setSpeed("warp" as never)).toThrow(/Speed must be/);
	});

	it("builds light commands", () => {
		expect(commands.setLight("chamber_light", "on")).toEqual({
			system: {
				command: "ledctrl",
				led_node: "chamber_light",
				led_mode: "on",
				led_on_time: 500,
				led_off_time: 500,
				loop_times: 0,
				interval_time: 0,
			},
		});
	});

	it("builds G-code commands", () => {
		expect(commands.gcode(["G28", "M400"]).print?.param).toBe("G28\nM400\n");
		expect(commands.setNozzleTemperature(219.6).print?.param).toBe(
			"M104 S220\n",
		);
		expect(commands.setBedTemperature(60).print?.param).toBe("M140 S60\n");
		expect(commands.setFan("chamber", 50).print?.param).toBe("M106 P3 S128\n");
		expect(() => commands.gcode("  ")).toThrow();
		expect(() => commands.setBedTemperature(900)).toThrow(/between 0 and 500/);
		expect(() => commands.setFan("partCooling", 101)).toThrow();
	});

	it("builds filament commands", () => {
		expect(commands.loadFilament(5).print).toMatchObject({
			command: "ams_change_filament",
			target: 5,
		});
		expect(commands.unloadFilament().print?.target).toBe(255);
		expect(commands.skipObjects([3, 7]).print).toEqual({
			command: "skip_objects",
			obj_list: [3, 7],
		});
		expect(() => commands.skipObjects([])).toThrow();
	});

	it("builds tray filament settings", () => {
		const ams = commands.setTrayFilament(
			{ unit: 1, slot: 2 },
			{
				material: "petg",
				color: "#00ff00",
				minTemperature: 230,
				maxTemperature: 260,
			},
		).print;
		expect(ams).toMatchObject({
			command: "ams_filament_setting",
			ams_id: 1,
			tray_id: 2,
			slot_id: 2,
			tray_type: "PETG",
			tray_info_idx: "GFG99",
			tray_color: "00FF00FF",
		});
		const external = commands.setTrayFilament("external", {
			material: "PLA",
			color: "FFFFFF",
			minTemperature: 190,
			maxTemperature: 230,
		}).print;
		expect(external).toMatchObject({ ams_id: 255, tray_id: 254, slot_id: 0 });
		expect(() =>
			commands.setTrayFilament("external", {
				material: "PLA",
				color: "red",
				minTemperature: 1,
				maxTemperature: 2,
			}),
		).toThrow(/Colour/);
	});

	describe("printFile", () => {
		it("uses file:///sdcard on P1 and X1", () => {
			const { print } = commands.printFile(models.P1S, {
				file: "/jobs/Benchy.gcode.3mf",
				plate: 2,
			});
			expect(print).toMatchObject({
				command: "project_file",
				param: "Metadata/plate_2.gcode",
				url: "file:///sdcard/jobs/Benchy.gcode.3mf",
				file: "Benchy.gcode.3mf",
				subtask_name: "Benchy",
				md5: "from_sd_card",
				bed_type: "auto",
				use_ams: false,
				timelapse: false,
			});
			expect(print).not.toHaveProperty("ams_mapping");
			expect(print).not.toHaveProperty("ams_mapping2");
		});

		it("uses file:///media/usb0 on the H2D and ftp:/// on newer models", () => {
			expect(commands.printFile(models.H2D, { file: "a.3mf" }).print?.url).toBe(
				"file:///media/usb0/a.3mf",
			);
			expect(
				commands.printFile(models.P2S, { file: "/a.3mf" }).print?.url,
			).toBe("ftp:///a.3mf");
		});

		it("derives use_ams and ams_mapping2 from the tray mapping", () => {
			const { print } = commands.printFile(models.H2D, {
				file: "/a.3mf",
				amsMapping: [5, -1, 128, 254],
			});
			expect(print).toMatchObject({
				use_ams: true,
				ams_mapping: [5, -1, 128, -1],
				ams_mapping2: [
					{ ams_id: 1, slot_id: 1 },
					{ ams_id: 255, slot_id: 255 },
					{ ams_id: 128, slot_id: 0 },
					{ ams_id: 254, slot_id: 0 },
				],
			});
			expect(
				commands.printFile(models.P1S, { file: "a.3mf", amsMapping: [254] })
					.print,
			).toMatchObject({ use_ams: false, ams_mapping: [-1] });
		});

		it("passes options and extra fields through", () => {
			const { print } = commands.printFile(models.X1C, {
				file: "a.3mf",
				name: "Custom",
				bedType: "textured_plate",
				timelapse: true,
				bedLeveling: false,
				md5: "abc",
				extra: { nozzle_mapping: [1] },
			});
			expect(print).toMatchObject({
				subtask_name: "Custom",
				bed_type: "textured_plate",
				timelapse: true,
				bed_leveling: false,
				md5: "abc",
				nozzle_mapping: [1],
			});
		});

		it("validates the plate and file", () => {
			expect(() =>
				commands.printFile(models.P1S, { file: "a.3mf", plate: 0 }),
			).toThrow();
			expect(() => commands.printFile(models.P1S, { file: " " })).toThrow();
		});
	});
});
