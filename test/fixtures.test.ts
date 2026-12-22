/**
 * Runs reports captured from real printers through `parseStatus()`. The
 * fixtures come from ha-bambulab; see THIRD_PARTY_NOTICES.md.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { models, type PrinterModel, parseStatus } from "../src";

function load(fixture: string, model: PrinterModel, extra: object = {}) {
	const url = new URL(`fixtures/${fixture}.json`, import.meta.url);
	const report = JSON.parse(readFileSync(url, "utf8"));
	return parseStatus({ ...report, ...extra }, models[model]);
}

describe("job", () => {
	it("reads the plate, source, and trays", () => {
		expect(load("x2d", "X2D").job).toMatchObject({
			plate: 3,
			id: "100000001",
			source: "cloud",
			// The first filament isn't used on this plate.
			trays: [null, 1],
			skippedObjects: [],
			startedAt: null,
		});
		// Older firmware only has the plate in the file name.
		expect(load("x1c-old-firmware", "X1C").job.plate).toBe(2);
		expect(load("a1", "A1").job).toMatchObject({ id: null, source: null });
	});

	it("reads the start time and skipped objects", () => {
		const { job } = load("h2s", "H2S", {
			gcode_start_time: "1750000000",
			s_obj: [79, 158],
		});
		expect(job.startedAt).toEqual(new Date(1_750_000_000_000));
		expect(job.skippedObjects).toEqual([79, 158]);
	});
});

describe("stage", () => {
	it("doesn't say printing when nothing is", () => {
		expect(load("a1", "A1").stage?.name).toBe("Idle");
		expect(load("h2c", "H2C", { stg_cur: 14 }).stage?.name).toBe("Idle");
		expect(load("h2d", "H2D").stage?.name).toBe("Printing");
	});

	it("lists the stages of the job", () => {
		expect(load("x1c", "X1C").stageQueue).toEqual([
			{ id: 2, name: "Heatbed preheating" },
			{ id: 14, name: "Cleaning nozzle tip" },
		]);
	});
});

describe("nozzles and hotends", () => {
	it("knows which nozzle is active and what feeds it", () => {
		expect(load("x2d", "X2D").nozzles).toMatchObject([
			{ id: 0, active: false, tray: null, filamentDetected: false },
			{ id: 1, active: true, tray: 1, filamentDetected: true },
		]);
	});

	it.each([
		["a1", "A1", "stainless_steel", null],
		["a2l", "A2L", "stainless_steel", "standard"],
		["h2d-pro", "H2D_PRO", "tungsten_carbide", "standard"],
		["x1c", "X1C", "hardened_steel", "standard"],
		["x1c-old-firmware", "X1C", "hardened_steel", null],
	] as const)(
		"decodes the nozzle type of %s",
		(file, model, material, flow) => {
			expect(load(file, model).nozzles[0]).toMatchObject({
				diameter: 0.4,
				material,
				flow,
			});
		},
	);

	it("lists the hotends in a rack", () => {
		const { rack } = load("h3c", "H3C");
		expect(rack).toMatchObject({ position: "up", busy: false });
		expect(rack?.hotends).toHaveLength(9);
		expect(rack?.hotends[1]).toMatchObject({
			slot: 1,
			tray: 29,
			filamentId: "GFA00",
			color: "#FFFFFFFF",
			swaps: 26,
			printHours: 6.19,
			maxTemperature: 350,
		});
		expect(rack?.hotends[7]).toMatchObject({ flow: "tpu_285" });
		expect(load("h2c", "H2C").rack?.hotends.map((h) => h.slot)).toEqual([
			0, 1, 2, 3, 5,
		]);
		expect(load("h2d", "H2D").rack).toBeNull();
	});
});

describe("AMS", () => {
	it("finds the active tray on dual-nozzle printers", () => {
		// Both report a `tray_now` that points at the wrong tray.
		expect(load("h2d", "H2D").ams.activeTray).toBe(7);
		expect(load("h2d-external-spool", "H2D").ams.activeTray).toBe(255);
		expect(load("h2s", "H2S").ams.activeTray).toBe(0);
	});

	it("says what the AMS is doing", () => {
		expect(load("a1", "A1").ams.activity).toBe("idle");
		expect(load("h2d", "H2D").ams.activity).toBe("assisting");
		expect(load("a1", "A1", { ams_status: 0x0103 }).ams.activity).toBe(
			"cutting_filament",
		);
	});

	it("recognizes every kind of AMS", () => {
		const types = (file: string, model: PrinterModel) =>
			load(file, model).ams.units.map((u) => [u.id, u.type]);
		expect(types("a1", "A1")).toEqual([[0, "ams_lite"]]);
		expect(types("a2l", "A2L")).toEqual([[16, "ams_lite"]]);
		expect(types("h3c", "H3C")).toEqual([[32, "ams_3h"]]);
		expect(types("p3c", "P3C")).toEqual([[36, "ams_3p"]]);
		expect(types("x1c-old-firmware", "X1C")).toEqual([[128, "ams_ht"]]);
		expect(types("x1c", "X1C")).toEqual([
			[0, "ams"],
			[1, "ams"],
			[2, "ams_2_pro"],
			[128, "ams_ht"],
		]);
	});

	it("numbers trays the way each printer does", () => {
		const filled = (file: string, model: PrinterModel) =>
			load(file, model)
				.ams.units.flatMap((u) => u.trays)
				.filter((t) => !t.empty)
				.map((t) => t.id);
		expect(filled("a2l", "A2L")).toEqual([25]);
		expect(filled("h3c", "H3C")).toEqual([28, 29]);
		expect(filled("p3c", "P3C")).toEqual([37, 38]);
	});

	it("tells an unidentified spool from an empty slot", () => {
		const ams = {
			tray_exist_bits: "1",
			ams: [{ id: "0", tray: [{ id: "0" }, { id: "1" }] }],
		};
		expect(
			load("a1", "A1", { ams }).ams.units[0]?.trays.map((t) => t.empty),
		).toEqual([false, true]);
	});

	it("reads spool details", () => {
		const tray = load("x1c", "X1C").ams.units[0]?.trays[0];
		expect(tray).toMatchObject({
			name: "PLA Matte",
			colorName: "Charcoal",
			remaining: 93,
			remainingGrams: 930,
			weight: 1000,
			diameter: 1.75,
			drying: { temperature: 55, hours: 8 },
		});
		expect(tray?.spoolId).toMatch(/^0+\d+$/);
		expect(load("h3c", "H3C").ams.units[0]?.trays[1]?.remainingGrams).toBe(669);
		// No RFID tag, so there's nothing to go on.
		expect(load("a1", "A1").ams.units[0]?.trays[0]).toMatchObject({
			spoolId: null,
			weight: null,
			diameter: null,
			remainingGrams: null,
		});
	});

	it("reads drying progress", () => {
		expect(load("h2c", "H2C").ams.units[0]?.drying).toMatchObject({
			active: true,
			phase: "drying",
			remainingMinutes: 716,
		});
		const [ams, , pro] = load("x1c", "X1C").ams.units;
		expect(ams?.drying).toBeNull();
		expect(pro?.drying).toMatchObject({ active: true, remainingMinutes: 583 });
	});

	it("reads why drying can't start, and the running program", () => {
		const unit = {
			id: "128",
			info: "2024",
			dry_time: 90,
			dry_setting: { dry_temperature: 70, dry_duration: 12 },
			dry_sf_reason: [6, 99],
			tray: [],
		};
		expect(
			load("x1c", "X1C", { ams: { ams: [unit] } }).ams.units[0]?.drying,
		).toEqual({
			active: true,
			phase: "drying",
			remainingMinutes: 90,
			temperature: 70,
			hours: 12,
			blockedBy: ["already_drying", "unknown"],
		});
	});

	it("splits a built-in AMS into zones", () => {
		const unit = load("h3c", "H3C").ams.units[0];
		expect(unit?.zones).toMatchObject([
			{ slots: [5, 7], humidity: 27, drying: { active: false } },
			{ slots: [0, 1, 2, 3, 4, 6, 8], humidity: 41 },
		]);
		expect(unit).toMatchObject({ humidity: 41, temperature: 16.2 });
		// Zones report a time even when they're off.
		expect(unit?.drying).toMatchObject({ active: false, remainingMinutes: 0 });
	});

	it("leaves out climate data the AMS lite doesn't have", () => {
		expect(load("a1", "A1").ams.units[0]).toMatchObject({
			humidityLevel: null,
			humidity: null,
			temperature: null,
			drying: null,
		});
	});
});

describe("chamber, fans, and airflow", () => {
	it("prefers the exact fan speeds of newer models", () => {
		expect(load("x2d", "X2D").fans).toEqual({
			partCooling: 80,
			auxiliary: 10,
			secondaryAuxiliary: 10,
			chamber: 70,
			heatbreak: 50,
		});
		expect(load("p2s", "P2S").fans.chamber).toBeNull();
		expect(load("x1c-old-firmware", "X1C").fans.auxiliary).toBe(70);
	});

	it("reads the airflow mode and chamber target", () => {
		const status = load("h2s", "H2S");
		expect(status.airDuct).toEqual({
			mode: "heating",
			availableModes: ["cooling", "heating", "exhaust"],
		});
		expect(status.chamberTarget).toBe(60);
		expect(load("a1", "A1")).toMatchObject({
			airDuct: null,
			chamberTarget: null,
		});
	});

	it("reads the door and cover", () => {
		expect(load("x1c-old-firmware", "X1C").doorOpen).toBe(true);
		expect(load("x1c", "X1C").doorOpen).toBe(false);
		expect(load("a1", "A1").doorOpen).toBeNull();
		const open = load("h2d", "H2D", { stat: "1800000" });
		expect(open).toMatchObject({ doorOpen: true, topCoverOpen: true });
		expect(load("p2s", "P2S").topCoverOpen).toBeNull();
	});
});

describe("system", () => {
	it("detects Developer Mode", () => {
		expect(load("h2d-pro", "H2D_PRO").developerMode).toBe(true);
		expect(load("h2d", "H2D").developerMode).toBe(false);
		expect(load("a1", "A1").developerMode).toBe(false);
		expect(load("x1c-old-firmware", "X1C").developerMode).toBeNull();
	});

	it("reads storage and network details", () => {
		expect(load("h3c", "H3C").storage).toEqual({
			state: "ready",
			totalBytes: 120111296 * 1024,
			freeBytes: (120111296 - 74952256) * 1024,
		});
		expect(load("h2c", "H2C")).toMatchObject({
			storageMounted: false,
			storage: { state: "missing", totalBytes: null },
		});
		expect(load("h2d-pro", "H2D_PRO").network).toEqual({
			ip: "192.168.1.50",
			wired: true,
		});
		expect(load("a1", "A1").network.wired).toBe(false);
	});

	it("reads firmware updates", () => {
		expect(load("a1", "A1").firmware).toEqual({
			updateAvailable: false,
			newVersion: null,
			updating: false,
			progress: null,
		});
		expect(
			load("a1", "A1", {
				upgrade_state: {
					status: "DOWNLOADING",
					progress: "40",
					new_version_state: 1,
					new_ver_list: [{ name: "ota", new_ver: "01.05.00.00" }],
				},
			}).firmware,
		).toEqual({
			updateAvailable: true,
			newVersion: "01.05.00.00",
			updating: true,
			progress: 40,
		});
	});

	it("reads accessories and cameras", () => {
		expect(load("h2d", "H2D").attachment).toBe("laser_10w");
		// Reported by the 3D-printing fan duct, which isn't an attachment.
		expect(load("h2c", "H2C").attachment).toBeNull();
		expect(load("h2d", "H2D").airPurifier).toBeNull();
		expect(
			load("h2d", "H2D", {
				aux: "2002001004",
				device: { aps: { gear: 15, pm: 12, rpm: 1800 } },
			}).airPurifier,
		).toEqual({ gear: "auto", particulates: 12, rpm: 1800 });
		expect(load("h3c", "H3C").camera).toMatchObject({
			active: "main",
			available: ["main"],
			resolution: "1080p",
		});
	});

	it("reads settings from old and new firmware", () => {
		expect(load("a1", "A1").settings).toMatchObject({
			autoRefill: true,
			readTagOnInsert: true,
			filamentTangleDetection: true,
			airPrintingDetection: "on",
			spaghettiDetection: null,
			doorOpenAction: null,
		});
		expect(load("x2d", "X2D").settings).toMatchObject({
			autoRefill: true,
			doorOpenAction: "warn",
			spaghettiDetection: "medium",
			aiMonitoring: null,
			displacementDetection: true,
			filamentTangleDetection: null,
		});
		expect(load("x1c", "X1C").settings.aiMonitoring).toBe("low");
	});

	it("leaves everything unknown before the first report", () => {
		const status = parseStatus({}, models.H2D);
		expect(status).toMatchObject({
			stage: null,
			doorOpen: null,
			homed: null,
			storage: null,
			storageMounted: null,
			developerMode: null,
			airDuct: null,
		});
		expect(Object.values(status.settings).every((v) => v === null)).toBe(true);
	});
});
