import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { commands } from "../src";
import { BambuPrinter, type BambuPrinterOptions } from "../src/printer";
import type { PrintReport } from "../src/state/report";
import {
	DEFAULT_STATE,
	type FakePrinter,
	type FakePrinterOptions,
	startFakePrinter,
} from "./support/fake-printer";
import { makeZip, PROJECT_FILES } from "./support/zip";

let fake: FakePrinter | undefined;
let printer: BambuPrinter | undefined;

afterEach(async () => {
	await printer?.disconnect();
	await fake?.close();
	printer = undefined;
	fake = undefined;
});

async function setup(
	fakeOptions: FakePrinterOptions = {},
	printerOptions: Partial<BambuPrinterOptions> = {},
) {
	fake = await startFakePrinter(fakeOptions);
	printer = new BambuPrinter({
		host: fake.host,
		port: fake.mqttPort,
		serial: fake.serial,
		accessCode: fake.accessCode,
		connectTimeout: 3000,
		commandTimeout: 1000,
		files: { port: fake.ftpPort },
		camera: { port: fake.cameraPort },
		...printerOptions,
	});
	return { fake, printer };
}

function nextEvent<T extends unknown[]>(
	target: BambuPrinter,
	event:
		| "status"
		| "stateChange"
		| "alert"
		| "printError"
		| "connect"
		| "disconnect"
		| "close",
): Promise<T> {
	return new Promise((resolve) =>
		target.once(event, (...args: unknown[]) => resolve(args as T)),
	);
}

describe("BambuPrinter", () => {
	it("validates options and detects the model", () => {
		expect(
			() => new BambuPrinter({ host: "", serial: "01P", accessCode: "x" }),
		).toThrowError(expect.objectContaining({ code: "INVALID_ARGUMENT" }));
		const p = new BambuPrinter({
			host: "h",
			serial: "01p00a000000000",
			accessCode: "x",
		});
		expect(p.model.id).toBe("P1S");
		expect(p.serial).toBe("01P00A000000000");
		expect(p.camera.transport).toBe("jpeg");
		expect(
			new BambuPrinter({
				host: "h",
				serial: "ZZZ",
				accessCode: "x",
				model: "H2C",
			}).camera.transport,
		).toBe("rtsp");
	});

	it("connects and has full status right away", async () => {
		const { printer } = await setup();
		expect(printer.connected).toBe(false);
		await printer.connect();
		expect(printer.connected).toBe(true);
		expect(printer.status.state).toBe("idle");
		expect(printer.status.nozzles[0]?.temperature.current).toBe(24.5);
		expect(printer.raw.wifi_signal).toBe("-48dBm");
		// connect() is idempotent.
		await printer.connect();
	});

	it("reads firmware versions after connecting", async () => {
		const { printer } = await setup();
		await printer.connect();
		const modules = await printer.getVersion();
		expect(modules[0]).toMatchObject({ name: "ota", sw_ver: "01.08.00.00" });
		expect(printer.firmware).toEqual(modules);
	});

	it("rejects a wrong access code without retrying", async () => {
		const { printer } = await setup({}, { accessCode: "wrong" });
		await expect(printer.connect()).rejects.toMatchObject({
			name: "ConnectionError",
			code: "AUTHENTICATION_FAILED",
		});
		expect(printer.connected).toBe(false);
	});

	it("fails fast when nothing is listening", async () => {
		const p = new BambuPrinter({
			host: "127.0.0.1",
			port: 1,
			serial: "01P00A000000000",
			accessCode: "x",
			connectTimeout: 2000,
		});
		await expect(p.connect()).rejects.toMatchObject({
			code: "CONNECTION_FAILED",
		});
	});

	it("times out when the printer never reports", async () => {
		const { printer } = await setup(
			{ onRequest: (section) => (section === "pushing" ? null : undefined) },
			{ connectTimeout: 500 },
		);
		await expect(printer.connect()).rejects.toMatchObject({ code: "TIMEOUT" });
	});

	it("merges partial reports and emits status and stateChange", async () => {
		const { fake, printer } = await setup();
		await printer.connect();

		const status = nextEvent<[unknown, unknown]>(printer, "status");
		const change = nextEvent<[string, string]>(printer, "stateChange");
		fake.report({
			gcode_state: "RUNNING",
			mc_percent: 12,
			bed_target_temper: 60,
		});

		const [next, previous] = await status;
		expect(next).toMatchObject({
			state: "printing",
			job: { progress: 12 },
			bed: { target: 60 },
		});
		expect(previous).toMatchObject({ state: "idle" });
		expect(await change).toEqual(["printing", "idle"]);
		// Untouched fields survive the merge.
		expect(printer.status.nozzles[0]?.temperature.current).toBe(24.5);
	});

	it("ignores command echoes when merging state", async () => {
		const { fake, printer } = await setup();
		await printer.connect();
		fake.send({ print: { command: "project_file", gcode_state: "RUNNING" } });
		fake.report({ mc_percent: 1 });
		await nextEvent(printer, "status");
		expect(printer.status.state).toBe("idle");
	});

	it("emits every raw message as report", async () => {
		const { fake, printer } = await setup();
		await printer.connect();
		const received = new Promise((resolve) => printer.on("report", resolve));
		fake.send({ xcam: { command: "xcam_control_set" } });
		expect(await received).toEqual({ xcam: { command: "xcam_control_set" } });
	});

	it("sends commands with increasing sequence ids", async () => {
		const { fake, printer } = await setup();
		await printer.connect();
		await printer.pause();
		await printer.setLight("chamber_light", true);
		await printer.setSpeed("silent");
		await printer.sendGcode("G28");
		await printer.setFan("partCooling", 100);
		await printer.home();
		await printer.loadFilament(2);
		await printer.unloadFilament();
		await printer.skipObjects([1]);
		await printer.setNozzleTemperature(200);
		await printer.setBedTemperature(55);
		await printer.resume();
		await printer.stop();
		await printer
			.waitFor(() => fake.requests.length >= 15, { timeout: 2000 })
			.catch(() => {});
		const sent = fake.requests.slice(-13).map((r) => Object.values(r)[0]);
		expect(sent.map((s) => s?.command)).toEqual([
			"pause",
			"ledctrl",
			"print_speed",
			"gcode_line",
			"gcode_line",
			"gcode_line",
			"ams_change_filament",
			"ams_change_filament",
			"skip_objects",
			"gcode_line",
			"gcode_line",
			"resume",
			"stop",
		]);
		const ids = sent.map((s) => Number(s?.sequence_id));
		expect(ids).toEqual([...ids].sort((a, b) => a - b));
		expect(new Set(ids).size).toBe(ids.length);
	});

	it("waits for replies with request()", async () => {
		const { printer } = await setup({
			onRequest: (_section, body) =>
				body.command === "ams_filament_setting"
					? {
							command: "ams_filament_setting",
							result: "fail",
							reason: "printing",
						}
					: undefined,
		});
		await printer.connect();
		const reply = await printer.request(commands.setLight("work_light", "off"));
		expect(reply).toMatchObject({ command: "ledctrl", result: "success" });

		await expect(
			printer.setTrayFilament(
				{ unit: 0, slot: 0 },
				{
					material: "PLA",
					color: "FFFFFF",
					minTemperature: 190,
					maxTemperature: 230,
				},
			),
		).rejects.toMatchObject({ name: "CommandError", code: "COMMAND_FAILED" });
	});

	it("times out a request that gets no reply", async () => {
		const { printer } = await setup({
			onRequest: (section) => (section === "print" ? null : undefined),
		});
		await printer.connect();
		await expect(
			printer.request(commands.pause(), { timeout: 200 }),
		).rejects.toMatchObject({
			code: "TIMEOUT",
		});
	});

	it("waits for a state with waitFor()", async () => {
		const { fake, printer } = await setup();
		await printer.connect();
		const paused = printer.waitFor((s) => s.state === "paused", {
			timeout: 2000,
		});
		fake.report({ gcode_state: "RUNNING" });
		await printer.pause();
		expect((await paused).state).toBe("paused");
		// Resolves immediately when already true.
		await expect(
			printer.waitFor((s) => s.state === "paused"),
		).resolves.toBeDefined();
		await expect(
			printer.waitFor(() => false, { timeout: 50 }),
		).rejects.toMatchObject({
			code: "TIMEOUT",
		});
		const controller = new AbortController();
		const aborted = printer.waitFor(() => false, { signal: controller.signal });
		controller.abort(new Error("cancelled"));
		await expect(aborted).rejects.toThrow("cancelled");
	});

	it("starts prints with model-specific payloads and AMS defaults", async () => {
		const { fake, printer } = await setup();
		await printer.connect();
		await printer.print({ file: "/benchy.3mf" });
		await printer.uploadAndPrint(Buffer.from("3mf"), {
			file: "/jobs/cube.3mf",
			plate: 3,
			useAms: false,
		});
		await printer
			.waitFor(() => fake.requests.length >= 4, { timeout: 1000 })
			.catch(() => {});
		const prints = fake.requests
			.map((r) => r.print)
			.filter((p) => p?.command === "project_file");
		expect(prints[0]).toMatchObject({
			url: "file:///sdcard/benchy.3mf",
			use_ams: true,
		});
		expect(prints[1]).toMatchObject({
			url: "file:///sdcard/jobs/cube.3mf",
			param: "Metadata/plate_3.gcode",
			use_ams: false,
		});
		expect(await printer.files.exists("/jobs/cube.3mf")).toBe(true);
	});

	describe("with reports from real printers", () => {
		/** Connects to a printer in the state of a fixture. */
		async function connectTo(
			fixture: string,
			model: NonNullable<BambuPrinterOptions["model"]>,
			extra: PrintReport = {},
		) {
			const url = new URL(`fixtures/${fixture}.json`, import.meta.url);
			const report = JSON.parse(readFileSync(url, "utf8")) as PrintReport;
			const context = await setup(
				{ state: { ...report, ...extra } },
				{ model },
			);
			await context.printer.connect();
			/** Runs `action` and returns the sections it sent, in order. */
			const sent = async (action: () => Promise<void>, count = 1) => {
				const isOwn = (r: Record<string, Record<string, unknown>>) =>
					!r.pushing && !r.info;
				const before = context.fake.requests.filter(isOwn).length;
				await action();
				await vi.waitFor(() =>
					expect(context.fake.requests.filter(isOwn)).toHaveLength(
						before + count,
					),
				);
				return context.fake.requests
					.filter(isOwn)
					.slice(before)
					.map((r) => Object.values(r)[0]);
			};
			return { ...context, sent };
		}

		it("loads and unloads at the filament's own temperature", async () => {
			const { printer, sent } = await connectTo("h2d", "H2D");
			// Tray 7 (PETG, 230-260) is loaded; tray 0 takes 190-230.
			expect(await sent(() => printer.loadFilament(0))).toMatchObject([
				{ target: 0, ams_id: 0, slot_id: 0, curr_temp: 245, tar_temp: 210 },
			]);
			expect(
				await sent(() => printer.loadFilament(0, { temperature: 225 })),
			).toMatchObject([{ tar_temp: 225 }]);
			expect(await sent(() => printer.unloadFilament())).toMatchObject([
				{ target: 255, ams_id: 1, slot_id: 255, tar_temp: 245 },
			]);
			await expect(printer.loadFilament(300)).rejects.toThrow(/0 to 255/);
		});

		it("maps the external spool of single-nozzle printers", async () => {
			const { printer, sent } = await connectTo("a1", "A1");
			expect(await sent(() => printer.loadFilament(254))).toMatchObject([
				{ target: 254, ams_id: 255, slot_id: 0, tar_temp: 215 },
			]);
		});

		it("uses the unit the P3C reports for its AMS", async () => {
			const { printer, sent } = await connectTo("p3c", "P3C");
			expect(
				await sent(() =>
					printer.print({ file: "/a.3mf", amsMapping: [-1, 38] }),
				),
			).toMatchObject([
				{
					ams_mapping: [-1, 38],
					ams_mapping2: [
						{ ams_id: 255, slot_id: 255 },
						{ ams_id: 36, slot_id: 1 },
					],
				},
			]);
		});

		it("resets pressure advance after changing a tray's filament", async () => {
			const { printer, sent } = await connectTo("h2d", "H2D");
			expect(
				await sent(
					() =>
						printer.setTrayFilament(5, {
							material: "PLA",
							color: "FFFFFF",
							minTemperature: 190,
							maxTemperature: 230,
						}),
					2,
				),
			).toMatchObject([
				{ command: "ams_filament_setting", ams_id: 1, slot_id: 1 },
				{ command: "extrusion_cali_sel", tray_id: 5, filament_id: "GFL99" },
			]);
		});

		it("dries with what the spools recommend", async () => {
			const { printer, sent } = await connectTo("x1c", "X1C");
			// ABS wants 80 °C, which the AMS 2 Pro can't reach.
			expect(await sent(() => printer.startDrying(2))).toMatchObject([
				{ ams_id: 2, temp: 65, duration: 8 },
			]);
			expect(await sent(() => printer.stopDrying(2))).toMatchObject([
				{ ams_id: 2, mode: 0 },
			]);
			await expect(printer.startDrying(0)).rejects.toMatchObject({
				code: "NOT_SUPPORTED",
			});
			await expect(printer.startDrying(9)).rejects.toMatchObject({
				code: "INVALID_ARGUMENT",
			});
			await expect(
				printer.startDrying(2, { temperature: 80, hours: 8 }),
			).rejects.toThrow(/up to 65/);
		});

		it("refuses to dry on firmware that ignores the command", async () => {
			const ams = { ams: [{ id: "128", info: "2004", tray: [] }] };
			const { printer, sent, fake } = await connectTo("a1", "A1", { ams });
			const program = { temperature: 65, hours: 8 };
			await expect(printer.startDrying(128, program)).rejects.toThrow(
				/touchscreen/,
			);
			const updated = nextEvent(printer, "status");
			fake.report({ fun2: "20" });
			await updated;
			expect(await sent(() => printer.startDrying(128, program))).toHaveLength(
				1,
			);
		});

		it("changes only settings the printer has", async () => {
			const { printer, sent } = await connectTo("a1", "A1");
			expect(
				await sent(
					() =>
						printer.updateSettings({
							promptSound: true,
							estimateRemaining: false,
						}),
					2,
				),
			).toMatchObject([
				{ sound_enable: true },
				{
					tray_read_option: true,
					startup_read_option: false,
					calibrate_remain_flag: false,
				},
			]);
			await expect(
				printer.updateSettings({ autoRefill: true, spaghettiDetection: "low" }),
			).rejects.toMatchObject({ code: "NOT_SUPPORTED" });
		});

		it("checks that the model has the hardware", async () => {
			const { printer } = await connectTo("a1", "A1");
			const unsupported = { code: "NOT_SUPPORTED" };
			await expect(printer.setAirDuct("heating")).rejects.toMatchObject(
				unsupported,
			);
			await expect(printer.moveHotendRack("up")).rejects.toMatchObject(
				unsupported,
			);
			await expect(printer.setChamberTemperature(50)).rejects.toMatchObject(
				unsupported,
			);
			await expect(printer.switchCamera("birdseye")).rejects.toMatchObject(
				unsupported,
			);
			await expect(
				printer.setNozzleTemperature(200, { nozzle: 1 }),
			).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
		});

		it("won't extrude through a cold nozzle", async () => {
			const { printer, sent } = await connectTo("h2d", "H2D");
			await expect(printer.extrude(5, { nozzle: 1 })).rejects.toThrow(
				/at 47 °C/,
			);
			expect(await sent(() => printer.extrude(5))).toMatchObject([
				{ command: "gcode_line" },
			]);
		});

		it("dismisses the current print error", async () => {
			const { printer, sent } = await connectTo("a1", "A1", {
				print_error: 0x07038012,
				subtask_id: "42",
			});
			expect(await sent(() => printer.clearPrintError())).toMatchObject([
				{ subtask_id: "42", print_error: 0x07038012 },
			]);
		});
	});

	it("emits alerts and print errors once, when they appear", async () => {
		const old = { attr: 0x03000100, code: 0x00010007 };
		const { fake, printer } = await setup({
			state: { ...DEFAULT_STATE, hms: [old] },
		});
		const alerts: string[] = [];
		printer.on("alert", (alert) => alerts.push(alert.code));
		await printer.connect();
		expect(alerts).toEqual([]);

		const error = nextEvent(printer, "printError");
		fake.report({
			hms: [old, { attr: 0x07000100, code: 0x00010001 }],
			print_error: 0x07038012,
		});
		await expect(error).resolves.toMatchObject([{ code: "0703-8012" }]);
		const updated = nextEvent(printer, "status");
		fake.report({ mc_percent: 5 });
		await updated;
		expect(alerts).toEqual(["0700-0100-0001-0001"]);
	});

	it("reads the plate being printed", async () => {
		const { fake, printer } = await setup({
			state: { ...DEFAULT_STATE, subtask_name: "Cube", plate_idx: 2 },
		});
		await printer.connect();
		expect(await printer.getCurrentPlate()).toBeNull();
		await printer.files.upload(makeZip(PROJECT_FILES), "/cache/Cube.gcode.3mf");
		await expect(printer.getCurrentPlate()).resolves.toMatchObject({
			file: "/cache/Cube.gcode.3mf",
			plate: { index: 2, objects: [{ id: 54 }] },
		});

		const updated = nextEvent(printer, "status");
		fake.report({ subtask_name: "x", gcode_file: "/sdcard/jobs/Other.3mf" });
		await updated;
		await printer.files.upload(makeZip(PROJECT_FILES), "/jobs/Other.3mf");
		await expect(printer.getCurrentPlate()).resolves.toMatchObject({
			file: "/jobs/Other.3mf",
		});
	});

	it("requires a target path when uploading a buffer", async () => {
		const { printer } = await setup();
		await printer.connect();
		await expect(
			printer.uploadAndPrint(Buffer.from("x")),
		).rejects.toMatchObject({
			code: "INVALID_ARGUMENT",
		});
	});

	it("throws NOT_CONNECTED before connecting", async () => {
		const { printer } = await setup();
		await expect(printer.pause()).rejects.toMatchObject({
			code: "NOT_CONNECTED",
		});
	});

	it("reconnects after the connection drops", async () => {
		const { fake, printer } = await setup({}, { reconnect: { delay: 100 } });
		await printer.connect();
		const disconnected = nextEvent(printer, "disconnect");
		const reconnected = nextEvent(printer, "connect");
		fake.dropClients();
		await disconnected;
		await reconnected;
		await printer
			.waitFor(() => printer?.connected === true, { timeout: 1000 })
			.catch(() => {});
		expect(printer.connected).toBe(true);
	});

	it("keeps retrying when the printer refuses a reconnect", async () => {
		const { fake, printer } = await setup({}, { reconnect: { delay: 50 } });
		await printer.connect();
		// The drop itself can raise an error too, so wait for the refusal.
		const refused = new Promise<void>((resolve) => {
			printer.on("error", (error) => {
				if (/server unavailable/i.test(error.message)) resolve();
			});
		});
		fake.refuseWith = 3; // server unavailable
		fake.dropClients();
		await refused;
		const reconnected = nextEvent(printer, "connect");
		fake.refuseWith = undefined;
		await reconnected;
		expect(printer.connected).toBe(true);
	});

	it("stops retrying when the access code is rejected on reconnect", async () => {
		const { fake, printer } = await setup({}, { reconnect: { delay: 50 } });
		await printer.connect();
		const closed = nextEvent(printer, "close");
		fake.refuseWith = 5; // not authorized
		fake.dropClients();
		await closed;
		let retries = 0;
		printer.on("reconnecting", () => retries++);
		await new Promise((resolve) => setTimeout(resolve, 200));
		expect(retries).toBe(0);
		expect(printer.connected).toBe(false);
	});

	it("stays down after disconnect() and emits close", async () => {
		const { printer } = await setup();
		await printer.connect();
		const closed = nextEvent(printer, "close");
		await printer.disconnect();
		await closed;
		expect(printer.connected).toBe(false);
		await expect(printer.pause()).rejects.toMatchObject({
			code: "NOT_CONNECTED",
		});
	});

	it("updates the access code and reconnects", async () => {
		const { fake, printer } = await setup({}, { accessCode: "stale-code" });
		await expect(printer.connect()).rejects.toMatchObject({
			code: "AUTHENTICATION_FAILED",
		});
		await printer.setAccessCode(fake.accessCode);
		await printer.connect();
		expect(printer.connected).toBe(true);
		expect((await printer.camera.snapshot()).data.length).toBeGreaterThan(0);
		expect(await printer.files.list("/")).toEqual([]);
	});

	it("supports await using", async () => {
		const { printer: p } = await setup();
		{
			await using scoped = p;
			await scoped.connect();
			expect(scoped.connected).toBe(true);
		}
		expect(p.connected).toBe(false);
	});

	describe("lifecycle edge cases", () => {
		it("shares one attempt between concurrent connect() calls", async () => {
			const { printer } = await setup();
			const events: string[] = [];
			for (const event of ["connect", "disconnect", "close"] as const) {
				printer.on(event, () => events.push(event));
			}
			await Promise.all([printer.connect(), printer.connect()]);
			expect(printer.connected).toBe(true);
			expect(events).toEqual(["connect"]);
		});

		it("restarts a pending connect() with a new access code", async () => {
			let pushes = 0;
			const { fake, printer } = await setup({
				onRequest: (section) =>
					section === "pushing" && pushes++ === 0 ? null : undefined,
			});
			const first = printer.connect();
			await new Promise((resolve) => setTimeout(resolve, 200));
			await printer.setAccessCode(fake.accessCode);
			await expect(first).resolves.toBeUndefined();
			expect(printer.connected).toBe(true);
		});

		it("doesn't emit close when the access code changes", async () => {
			const { fake, printer } = await setup();
			await printer.connect();
			const events: string[] = [];
			printer.on("close", () => events.push("close"));
			printer.on("connect", () => events.push("connect"));
			await printer.setAccessCode(fake.accessCode);
			expect(events).toEqual(["connect"]);
		});

		it("rejects a pending connect() when disconnect() is called", async () => {
			const { printer } = await setup({
				onRequest: (section) => (section === "pushing" ? null : undefined),
			});
			const attempt = printer.connect();
			const outcome = expect(attempt).rejects.toMatchObject({
				code: "NOT_CONNECTED",
			});
			await new Promise((resolve) => setTimeout(resolve, 200));
			await printer.disconnect();
			await outcome;
		});

		it("rejects pending requests as soon as it disconnects", async () => {
			const { printer } = await setup({
				onRequest: (section) => (section === "print" ? null : undefined),
			});
			await printer.connect();
			const started = Date.now();
			const pending = expect(
				printer.request(commands.pause(), { timeout: 5000 }),
			).rejects.toMatchObject({ code: "NOT_CONNECTED" });
			await printer.disconnect();
			await pending;
			expect(Date.now() - started).toBeLessThan(1000);
		});

		it("emits disconnect once per drop", async () => {
			const { fake, printer } = await setup({}, { reconnect: { delay: 50 } });
			await printer.connect();
			let disconnects = 0;
			printer.on("disconnect", () => disconnects++);
			const back = nextEvent(printer, "connect");
			fake.dropClients();
			await back;
			expect(disconnects).toBe(1);
		});

		it("rejects waitFor() with an already-aborted signal", async () => {
			const { printer } = await setup();
			const controller = new AbortController();
			controller.abort(new Error("early"));
			await expect(
				printer.waitFor(() => false, { signal: controller.signal }),
			).rejects.toThrow("early");
		});

		it("keeps working when a listener throws", async () => {
			const { fake, printer } = await setup();
			await printer.connect();
			const rethrown: unknown[] = [];
			const original = globalThis.queueMicrotask;
			globalThis.queueMicrotask = (callback) =>
				original(() => {
					try {
						callback();
					} catch (error) {
						rethrown.push(error);
					}
				});
			try {
				printer.once("status", () => {
					throw new Error("listener bug");
				});
				const seen = printer.waitFor((s) => s.job.progress === 5, {
					timeout: 1000,
				});
				fake.report({ mc_percent: 5 });
				await seen;
				fake.report({ mc_percent: 6 });
				await printer.waitFor((s) => s.job.progress === 6, { timeout: 1000 });
			} finally {
				globalThis.queueMicrotask = original;
			}
			expect(rethrown).toEqual([new Error("listener bug")]);
		});

		it("stays disconnected when disconnect() follows connect() straight away", async () => {
			const { printer } = await setup();
			const attempt = printer.connect();
			const rejected = expect(attempt).rejects.toMatchObject({
				code: "NOT_CONNECTED",
			});
			await printer.disconnect();
			await rejected;
			await new Promise((resolve) => setTimeout(resolve, 300));
			expect(printer.connected).toBe(false);
		});

		it("rejects waitFor() when the predicate throws, without breaking events", async () => {
			const { fake, printer } = await setup();
			await printer.connect();
			const bug = new Error("predicate bug");
			let calls = 0;
			const waiting = printer.waitFor(() => {
				if (calls++ > 0) throw bug;
				return false;
			});
			const status = nextEvent(printer, "status");
			fake.report({ mc_percent: 5 });
			await expect(waiting).rejects.toBe(bug);
			await expect(status).resolves.toBeDefined();
			await expect(
				printer.waitFor(() => {
					throw bug;
				}),
			).rejects.toBe(bug);
		});
	});
});
