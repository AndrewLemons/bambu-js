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

	it("addresses trays the way each AMS expects", () => {
		const load = (tray: Parameters<typeof commands.loadFilament>[0]) => {
			const { target, ams_id, slot_id } = commands.loadFilament(tray)
				.print as Record<string, unknown>;
			return [target, ams_id, slot_id];
		};
		expect(load(0)).toEqual([0, 0, 0]);
		expect(load({ unit: 1, slot: 2 })).toEqual([6, 1, 2]);
		expect(load(25)).toEqual([16, 16, 1]);
		expect(load(128)).toEqual([128, 128, 0]);
		// 255 used to be sent as is, which unloads.
		expect(load(255)).toEqual([254, 255, 0]);
		expect(load({ unit: 254, slot: 0 })).toEqual([254, 254, 0]);
		expect(load(254)).toEqual([254, undefined, undefined]);
		expect(commands.unloadFilament(1).print).toMatchObject({
			target: 255,
			ams_id: 1,
			slot_id: 255,
		});
	});

	it("sets a specific nozzle on dual-nozzle printers", () => {
		expect(commands.setNozzleTemperature(210, 1).print).toEqual({
			command: "set_nozzle_temp",
			extruder_index: 1,
			target_temp: 210,
		});
		expect(commands.extrude(5, 1).print).toEqual({
			command: "set_extrusion_length",
			extruder_index: 1,
			length: 5,
		});
	});

	it("heats the chamber within the model's limits", () => {
		const param = (model: keyof typeof models, celsius: number) =>
			commands.setChamberTemperature(models[model], celsius).print?.param;
		expect(param("X1E", 50)).toBe("M141 S50\n");
		expect(param("H2D", 60)).toBe("M145 P1\nM141 S60\n");
		expect(param("H2D", 0)).toBe("M141 S0\nM145 P0\n");
		expect(() => param("H2D", 90)).toThrow(/between 0 and 65/);
		expect(() => param("P1S", 40)).toThrowError(
			expect.objectContaining({ code: "NOT_SUPPORTED" }),
		);
	});

	it("moves axes and extrudes", () => {
		expect(commands.move({ x: 10, z: -2.5 }).print?.param).toBe(
			"M211 S\nM211 X1 Y1 Z1\nM1002 push_ref_mode\nG91\nG1 X10 F3000\nG1 Z-2.5 F900\nM1002 pop_ref_mode\nM211 R\n",
		);
		expect(() => commands.move({ x: 0 })).toThrow(/at least one axis/);
		expect(() => commands.move({ x: Number.NaN, y: 1 })).toThrow(/numbers/);
		expect(() => commands.move({ y: Number.POSITIVE_INFINITY })).toThrow();
		expect(commands.extrude(-5).print?.param).toBe("M83\nG0 E-5 F900\n");
		expect(() => commands.extrude(0)).toThrow();
	});

	it("builds calibration steps", () => {
		expect(
			commands.calibrate({ bedLeveling: true, motorNoise: true }).print,
		).toEqual({ command: "calibration", option: 0b1010 });
		expect(() => commands.calibrate({})).toThrow();
	});

	it("builds drying commands", () => {
		expect(
			commands.startDrying(128, { temperature: 65, hours: 8 }).print,
		).toMatchObject({
			command: "ams_filament_drying",
			ams_id: 128,
			mode: 1,
			temp: 65,
			duration: 8,
			cooling_temp: 45,
			rotate_tray: false,
		});
		expect(commands.stopDrying(128).print).toMatchObject({ mode: 0, temp: 0 });
		expect(() =>
			commands.startDrying(0, { temperature: 40, hours: 8 }),
		).toThrow(/between 45 and 85/);
		expect(() =>
			commands.startDrying(0, { temperature: 60, hours: 0 }),
		).toThrow(/from 1 to 24/);
	});

	it("builds accessory and camera commands", () => {
		expect(commands.setAirDuct("heating").print).toEqual({
			command: "set_airduct",
			modeId: 1,
			submode: -1,
		});
		expect(() => commands.setAirDuct("toString" as never)).toThrow(/one of/);
		expect(commands.setAirPurifier("auto").print?.action).toBe("15");
		expect(commands.moveHotendRack("b").print?.action).toBe(2);
		expect(commands.setBuzzer("silent").print?.mode).toBe(0);
		expect(commands.switchCamera("birdseye").camera?.camera_id).toBe(5);
		expect(commands.setRecording(false).camera?.control).toBe("disable");
		expect(commands.setTimelapse(true).camera?.control).toBe("enable");
	});

	it("groups settings into the commands that change them", () => {
		expect(
			commands.updateSettings(
				models.H2S,
				{
					promptSound: false,
					stepLossRecovery: true,
					readTagOnInsert: false,
					spaghettiDetection: "high",
					buildPlateDetection: false,
					doorOpenAction: "pause",
				},
				{ readTagsOnStartup: true, estimateRemaining: true },
			),
		).toEqual([
			{ print: { command: "print_option", sound_enable: false } },
			{ print: { command: "print_option", option: 1, auto_recovery: true } },
			{
				print: {
					command: "ams_user_setting",
					ams_id: -1,
					tray_read_option: false,
					startup_read_option: true,
					calibrate_remain_flag: true,
				},
			},
			{
				xcam: {
					command: "xcam_control_set",
					module_name: "spaghetti_detector",
					control: true,
					enable: true,
					print_halt: true,
					halt_print_sensitivity: "high",
				},
			},
			{
				xcam: {
					command: "xcam_control_set",
					module_name: "buildplate_marker_detector",
					control: false,
					enable: false,
					print_halt: true,
				},
			},
			{ system: { command: "set_door_stat", config: 2 } },
		]);
		expect(
			commands.updateSettings(models.A1, { airPrintingDetection: "off" }),
		).toEqual([
			{ print: { command: "print_option", air_print_detect: false } },
		]);
		expect(() => commands.updateSettings(models.A1, {})).toThrow();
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
		const right = commands.setTrayFilament(
			{ external: 255 },
			{
				material: "PLA",
				color: "FFFFFF",
				minTemperature: 190,
				maxTemperature: 230,
			},
		).print;
		expect(right).toMatchObject({ ams_id: 255, tray_id: 254, slot_id: 0 });
		expect(
			commands.resetPressureAdvance({ unit: 1, slot: 2 }, "GFA00", 0.6).print,
		).toMatchObject({ tray_id: 6, cali_idx: -1, nozzle_diameter: "0.6" });
		expect(() =>
			commands.setTrayFilament("external", {
				material: "PLA",
				color: "red",
				minTemperature: 1,
				maxTemperature: 2,
			}),
		).toThrow(/Color/);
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
				auto_bed_leveling: 1,
				extrude_cali_flag: 1,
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
			expect(
				commands.printFile(models.H3C, {
					file: "a.3mf",
					amsMapping: [29, { unit: 32, slot: 0 }, 247],
				}).print,
			).toMatchObject({
				ams_mapping: [29, 28, -1],
				ams_mapping2: [
					{ ams_id: 32, slot_id: 1 },
					{ ams_id: 32, slot_id: 0 },
					{ ams_id: 247, slot_id: 0 },
				],
			});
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
				auto_bed_leveling: 0,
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
