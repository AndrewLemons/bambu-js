import { isUtf8 } from "node:buffer";
import { randomBytes } from "node:crypto";
import { EventEmitter } from "node:events";
import { basename, posix } from "node:path";
import mqtt from "mqtt";
import { CameraClient, type CameraClientOptions } from "./camera";
import type {
	AmsControlAction,
	CalibrationSteps,
	Command,
	DryingOptions,
	FanName,
	FlashOptions,
	Move,
	PrintOptions,
	SettingsUpdate,
	TrayFilament,
} from "./commands";
import * as commands from "./commands";
import {
	BambuError,
	CommandError,
	ConnectionError,
	TimeoutError,
} from "./errors";
import {
	FileClient,
	type FileClientOptions,
	type TransferOptions,
	type UploadSource,
} from "./files";
import type { HmsAlert } from "./hms";
import {
	type LightNode,
	type ModelInfo,
	type PrinterModel,
	resolveModel,
} from "./models";
import { type ProjectPlate, readProject } from "./project";
import type { AmsUnitStatus, TrayStatus } from "./state/ams";
import { isStatusReport, mergeReport } from "./state/merge";
import type {
	PrintReport,
	RawVersionModule,
	ReportMessage,
} from "./state/report";
import {
	type AirDuctMode,
	type AirPurifierGear,
	type CameraName,
	type LightMode,
	type PrinterStatus,
	type PrintState,
	parseStatus,
	type SpeedLevel,
} from "./state/status";
import { isExternal, type TrayLocation, trayLocation } from "./state/trays";
import { flag } from "./state/values";

/** Options for {@link BambuPrinter}. */
export interface BambuPrinterOptions {
	/** IP address or hostname. */
	host: string;
	/** Serial number, shown under Settings › Device on the printer. */
	serial: string;
	/** LAN access code, shown under Settings › Network (or WLAN) on the printer. */
	accessCode: string;
	/**
	 * Printer model. Optional: it's read from the serial number. Pass it if the
	 * serial's prefix isn't one the library knows.
	 */
	model?: PrinterModel;
	/** Milliseconds to wait for the connection and first status. Defaults to 10 000. */
	connectTimeout?: number;
	/** Milliseconds to wait for a reply in {@link BambuPrinter.request}. Defaults to 10 000. */
	commandTimeout?: number;
	/**
	 * Reconnect automatically after the connection drops. Defaults to `true`,
	 * retrying every 5 seconds. Pass `false` to turn it off or `{ delay }` to
	 * change the interval.
	 */
	reconnect?: boolean | { delay?: number };
	/** Extra options for {@link BambuPrinter.files}. */
	files?: Pick<FileClientOptions, "port" | "timeout" | "idleTimeout">;
	/** Extra options for {@link BambuPrinter.camera}. */
	camera?: Pick<
		CameraClientOptions,
		"port" | "timeout" | "maxFrameSize" | "ffmpegPath"
	>;
	/** MQTT port. Defaults to 8883. */
	port?: number;
}

/** Events emitted by {@link BambuPrinter}. */
export interface PrinterEvents {
	/** The MQTT session is up. Fires again after each reconnect. */
	connect: [];
	/** An established connection dropped. Fires once per drop; if reconnecting is on, retries follow. */
	disconnect: [];
	/** A reconnect attempt is starting. Each failed attempt also emits `error`. */
	reconnecting: [];
	/**
	 * The connection is closed for good: `disconnect()` was called, the access
	 * code was rejected on reconnect, or the connection dropped with
	 * reconnecting turned off.
	 */
	close: [];
	/** The printer's state changed. */
	status: [status: PrinterStatus, previous: PrinterStatus];
	/** {@link PrinterStatus.state} changed, e.g. from `printing` to `finished`. */
	stateChange: [state: PrintState, previous: PrintState];
	/**
	 * A new HMS alert appeared. Alerts that were already active when you
	 * connected don't fire this; find those in {@link PrinterStatus.hms}.
	 */
	alert: [alert: HmsAlert];
	/** The printer reported a new print error. */
	printError: [error: NonNullable<PrinterStatus["printError"]>];
	/** Every message from the printer, before any processing. */
	report: [message: ReportMessage];
	/**
	 * Something went wrong in the background, such as a failed reconnect.
	 * Unlike a plain EventEmitter, unhandled errors aren't thrown.
	 */
	error: [error: BambuError];
}

/** Options for {@link BambuPrinter.waitFor}. */
export interface WaitOptions {
	/** Milliseconds before rejecting with a {@link TimeoutError}. Defaults to no limit. */
	timeout?: number;
	signal?: AbortSignal;
}

/** The plate being printed; see {@link BambuPrinter.getCurrentPlate}. */
export interface CurrentPlate {
	/** Path of the 3MF file on the printer. */
	file: string;
	plate: ProjectPlate;
}

/** Folders jobs from the slicer and from Bambu Cloud end up in. */
const PROJECT_FOLDERS = ["/cache", "/"];

/** Below this, filament is too stiff to push through the nozzle. */
const MIN_EXTRUDE_TEMPERATURE = 170;

const NOT_CONNECTED = "Not connected to the printer. Call connect() first.";

/** Signals that setAccessCode() restarted a connection attempt. */
const SUPERSEDED = Symbol("superseded");

function notSupported(message: string): BambuError {
	return new BambuError("NOT_SUPPORTED", message);
}

/** The middle of a filament's recommended nozzle temperature range. */
function midpoint(tray: TrayStatus | undefined): number | undefined {
	const range = tray?.nozzleTemperature;
	return range ? Math.round((range.min + range.max) / 2) : undefined;
}

/** A job's file name without its folder and extension. */
function jobName(file: string): string {
	return posix.basename(file).replace(/(\.gcode)?\.3mf$/i, "");
}

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/**
 * A connection to one Bambu Lab printer on the local network.
 *
 * It keeps an MQTT session open for live status and commands, and exposes
 * the printer's storage ({@link files}) and camera ({@link camera}).
 *
 * @example
 * ```ts
 * import { BambuPrinter } from "bambu-js";
 *
 * const printer = new BambuPrinter({
 *   host: "192.168.1.50",
 *   serial: "01P00A000000000",
 *   accessCode: "12345678",
 * });
 *
 * await printer.connect();
 * console.log(printer.status.state, printer.status.job.progress);
 *
 * printer.on("stateChange", (state) => {
 *   if (state === "finished") console.log("Print done!");
 * });
 * ```
 */
export class BambuPrinter extends EventEmitter<PrinterEvents> {
	/** Facts about this printer's model. */
	readonly model: ModelInfo;
	readonly host: string;
	readonly serial: string;
	/** Files on the printer's SD card or USB drive. */
	readonly files: FileClient;
	/** The printer's camera. */
	readonly camera: CameraClient;

	readonly #options: BambuPrinterOptions;
	#accessCode: string;
	#client: mqtt.MqttClient | undefined;
	/** `true` once `connect()` has succeeded for the current client. */
	#established = false;
	/** Bumped by disconnect(), so work that awaited across it can tell. */
	#generation = 0;
	#connecting: Promise<void> | undefined;
	#cancelConnect:
		| ((reason: BambuError | typeof SUPERSEDED) => void)
		| undefined;
	readonly #pending = new Set<(error: BambuError) => void>();
	/**
	 * Carries reports to the library's own waiters (`connect`, `request`,
	 * `waitFor`). It fires before the public events, so a listener that
	 * throws can't stop them from seeing an update.
	 */
	readonly #internal = new EventEmitter<{
		report: [message: ReportMessage];
		status: [status: PrinterStatus];
	}>();
	#raw: PrintReport = {};
	#status: PrinterStatus | undefined;
	#firmware: RawVersionModule[] | undefined;
	// Start at a random offset so two clients talking to the same printer
	// don't mistake each other's replies for their own.
	#sequence = Math.floor(Math.random() * 1_000_000);

	constructor(options: BambuPrinterOptions) {
		super();
		for (const key of ["host", "serial", "accessCode"] as const) {
			if (typeof options[key] !== "string" || options[key].trim() === "") {
				throw new BambuError(
					"INVALID_ARGUMENT",
					`\`${key}\` is required and must be a non-empty string.`,
				);
			}
		}
		this.#options = options;
		this.host = options.host.trim();
		this.serial = options.serial.trim().toUpperCase();
		this.#accessCode = options.accessCode.trim();
		this.model = resolveModel(options.model, this.serial);

		this.files = new FileClient({
			...options.files,
			host: this.host,
			accessCode: this.#accessCode,
			model: this.model,
		});
		this.camera = new CameraClient({
			...options.camera,
			host: this.host,
			accessCode: this.#accessCode,
			model: this.model,
			liveviewEnabled: () => this.status.camera.liveview,
		});
	}

	/** `true` while the MQTT session is up. */
	get connected(): boolean {
		return this.#client?.connected ?? false;
	}

	/**
	 * The latest state in a model-agnostic shape. Fields stay `null` until the
	 * printer reports them; after `connect()` resolves they're filled in.
	 */
	get status(): PrinterStatus {
		this.#status ??= parseStatus(this.#raw, this.model);
		return this.#status;
	}

	/**
	 * The printer's full raw `print` state, merged from every report. Use it
	 * for fields {@link status} doesn't cover.
	 */
	get raw(): Readonly<PrintReport> {
		return this.#raw;
	}

	/** Firmware modules, once the printer has answered `get_version`. */
	get firmware(): readonly RawVersionModule[] | undefined {
		return this.#firmware;
	}

	/**
	 * Connects and waits for the first full status report, so
	 * {@link status} is populated as soon as this resolves. Calling it again
	 * while connecting returns the same promise; calling it while connected
	 * does nothing.
	 *
	 * @throws {ConnectionError} `AUTHENTICATION_FAILED` if the access code is
	 *   wrong, `CONNECTION_FAILED` if the printer can't be reached, or
	 *   `NOT_CONNECTED` if `disconnect()` is called first.
	 * @throws {TimeoutError} If nothing arrives within `connectTimeout`.
	 */
	connect(): Promise<void> {
		if (this.#connecting) return this.#connecting;
		if (this.#established && this.connected) return Promise.resolve();
		const generation = this.#generation;
		const attempt = (async () => {
			try {
				// setAccessCode() restarts an attempt in progress with the new code.
				for (;;) {
					try {
						return await this.#open(generation);
					} catch (error) {
						if (error !== SUPERSEDED) throw error;
					}
				}
			} finally {
				this.#connecting = undefined;
			}
		})();
		this.#connecting = attempt;
		return attempt;
	}

	/**
	 * Closes the MQTT connection, then the FTPS connection once any queued
	 * file operations finish. Pending `connect()` and `request()` calls reject.
	 */
	async disconnect(): Promise<void> {
		this.#generation++;
		const wasOpen = this.#established;
		await Promise.all([
			this.#teardown(
				new ConnectionError("disconnect() was called.", {
					code: "NOT_CONNECTED",
				}),
			),
			this.files.close(),
		]);
		if (wasOpen) this.#emit("close");
	}

	async [Symbol.asyncDispose](): Promise<void> {
		await this.disconnect();
	}

	/**
	 * Changes the access code, for example after it was reset on the printer.
	 * If connected or connecting, the MQTT session reopens with the new code
	 * and this resolves once it's back.
	 */
	async setAccessCode(accessCode: string): Promise<void> {
		if (!accessCode.trim()) {
			throw new BambuError(
				"INVALID_ARGUMENT",
				"The access code must not be empty.",
			);
		}
		this.#accessCode = accessCode.trim();
		this.files._setAccessCode(this.#accessCode);
		this.camera._setAccessCode(this.#accessCode);
		if (this.#connecting) {
			this.#cancelConnect?.(SUPERSEDED);
			await this.#connecting;
		} else if (this.#client) {
			const generation = this.#generation;
			await this.#teardown(
				new ConnectionError("The access code changed.", {
					code: "NOT_CONNECTED",
				}),
			);
			if (generation === this.#generation) await this.connect();
		}
	}

	/**
	 * Sends a raw command without waiting for a reply, and returns the
	 * `sequence_id` it was sent with. Use the {@link commands} builders or
	 * write your own payload.
	 */
	async publish(command: Command): Promise<string> {
		const sequenceId = this.#nextSequence();
		await this.#send(command, sequenceId);
		return sequenceId;
	}

	/**
	 * Sends a command and waits for the printer's reply to it.
	 *
	 * @returns The reply section (e.g. the `print` object).
	 * @throws {CommandError} If the reply's `result` isn't `"success"`.
	 * @throws {TimeoutError} If no reply arrives in time. Not every command
	 *   gets a reply on every firmware, so prefer {@link waitFor} to confirm
	 *   state changes.
	 * @throws {ConnectionError} `NOT_CONNECTED` if the connection closes first.
	 */
	async request(
		command: Command,
		options: { timeout?: number } = {},
	): Promise<Record<string, unknown>> {
		const timeout = options.timeout ?? this.#options.commandTimeout ?? 10_000;
		const [section] = Object.keys(command);
		if (!section) throw new BambuError("INVALID_ARGUMENT", "Empty command.");
		const name = command[section]?.command;
		const label = String(name ?? section);
		// The id is fixed before sending so a reply that arrives in the same
		// packet as the publish acknowledgement can't be missed.
		const sequenceId = this.#nextSequence();

		let fail!: (error: BambuError) => void;
		const reply = new Promise<Record<string, unknown>>((resolve, reject) => {
			const settle = () => {
				clearTimeout(timer);
				this.#internal.off("report", onReport);
				this.#pending.delete(fail);
			};
			fail = (error) => {
				settle();
				reject(error);
			};
			const timer = setTimeout(() => {
				fail(
					new TimeoutError(
						`The printer didn't reply to "${label}" within ${timeout} ms.`,
					),
				);
			}, timeout);
			timer.unref();
			const onReport = (message: ReportMessage) => {
				const body = message[section] as Record<string, unknown> | undefined;
				if (
					!body ||
					String(body.sequence_id) !== sequenceId ||
					(name !== undefined && body.command !== name)
				) {
					return;
				}
				const result = body.result;
				if (typeof result === "string" && result.toLowerCase() !== "success") {
					const reason = body.reason || body.errno || result;
					fail(
						new CommandError(
							`The printer rejected "${label}": ${String(reason)}`,
							body,
						),
					);
				} else {
					settle();
					resolve(body);
				}
			};
			this.#internal.on("report", onReport);
			this.#pending.add(fail);
		});
		// Mark as handled until the caller awaits it below.
		reply.catch(() => {});

		try {
			await this.#send(command, sequenceId);
		} catch (error) {
			fail(error as BambuError);
		}
		return reply;
	}

	/**
	 * Resolves once `predicate` returns `true` for the current status, checking
	 * immediately and then on every update.
	 *
	 * @example
	 * ```ts
	 * await printer.print({ file: "/benchy.3mf" });
	 * await printer.waitFor((s) => s.state === "printing", { timeout: 60_000 });
	 * ```
	 */
	waitFor(
		predicate: (status: PrinterStatus) => boolean,
		options: WaitOptions = {},
	): Promise<PrinterStatus> {
		try {
			if (predicate(this.status)) return Promise.resolve(this.status);
		} catch (error) {
			return Promise.reject(error);
		}
		const { signal } = options;
		if (signal?.aborted) return Promise.reject(signal.reason);
		return new Promise((resolve, reject) => {
			let timer: NodeJS.Timeout | undefined;
			const cleanup = () => {
				clearTimeout(timer);
				this.#internal.off("status", onStatus);
				signal?.removeEventListener("abort", onAbort);
			};
			const onStatus = (status: PrinterStatus) => {
				let matched: boolean;
				try {
					matched = predicate(status);
				} catch (error) {
					cleanup();
					reject(error);
					return;
				}
				if (!matched) return;
				cleanup();
				resolve(status);
			};
			const onAbort = () => {
				cleanup();
				reject(signal?.reason);
			};
			if (options.timeout !== undefined) {
				timer = setTimeout(() => {
					cleanup();
					reject(
						new TimeoutError(
							`The printer didn't reach the expected state within ${options.timeout} ms.`,
						),
					);
				}, options.timeout);
			}
			this.#internal.on("status", onStatus);
			signal?.addEventListener("abort", onAbort, { once: true });
		});
	}

	/**
	 * Asks the printer for its complete state. Rarely needed, since updates
	 * arrive on their own. Firmware lags if this runs more than about every
	 * 10 seconds.
	 */
	async refresh(): Promise<void> {
		await this.publish(commands.pushAll());
	}

	/** Reads firmware versions of the printer's modules (mainboard, AMS, toolhead, ...). */
	async getVersion(): Promise<RawVersionModule[]> {
		const reply = await this.request(commands.getVersion());
		const modules = Array.isArray(reply.module)
			? (reply.module as RawVersionModule[])
			: [];
		this.#firmware = modules;
		return modules;
	}

	/** Pauses the current print. */
	async pause(): Promise<void> {
		await this.publish(commands.pause());
	}

	/** Resumes a paused print. */
	async resume(): Promise<void> {
		await this.publish(commands.resume());
	}

	/** Cancels the current print. */
	async stop(): Promise<void> {
		await this.publish(commands.stop());
	}

	/**
	 * Starts printing a sliced 3MF that's already on the printer.
	 *
	 * If you don't pass `useAms`, the AMS is used when one is attached.
	 * Resolves once the command is sent; use {@link waitFor} to wait until
	 * the print is actually running.
	 */
	async print(options: PrintOptions): Promise<void> {
		const useAms =
			options.useAms ??
			(options.amsMapping ? undefined : this.status.ams.units.length > 0);
		await this.publish(
			commands.printFile(this.model, {
				...options,
				...(options.amsMapping
					? {
							amsMapping: options.amsMapping.map((tray) =>
								typeof tray === "number" && tray < 0
									? tray
									: this.#locate(tray),
							),
						}
					: {}),
				...(useAms === undefined ? {} : { useAms }),
			}),
		);
	}

	/**
	 * Uploads a sliced 3MF and starts printing it.
	 *
	 * @param source - Local file path, `Buffer`, or readable stream.
	 * @param options - Print options. `file` sets where it's uploaded and
	 *   defaults to the source's file name in the storage root.
	 */
	async uploadAndPrint(
		source: UploadSource,
		options: Omit<PrintOptions, "file"> & {
			file?: string;
			onProgress?: TransferOptions["onProgress"];
		} = {},
	): Promise<void> {
		const { onProgress, ...printOptions } = options;
		const file =
			printOptions.file ??
			(typeof source === "string" ? `/${basename(source)}` : undefined);
		if (!file) {
			throw new BambuError(
				"INVALID_ARGUMENT",
				"Pass `file` to say where to upload a Buffer or stream.",
			);
		}
		await this.files.upload(source, file, onProgress ? { onProgress } : {});
		await this.print({ ...printOptions, file });
	}

	/**
	 * Downloads the 3MF file of the current (or last) job and reads the plate
	 * being printed: the filament it needs, the objects on it with the ids
	 * {@link skipObjects} takes, and its preview image.
	 *
	 * Returns `null` if the file isn't on the printer's SD card or USB drive.
	 * Some models keep jobs in internal storage, which can't be read. The
	 * whole file is downloaded, so call this once per print.
	 */
	async getCurrentPlate(): Promise<CurrentPlate | null> {
		const { job } = this.status;
		const names = new Set<string>();
		const folders = new Set(PROJECT_FOLDERS);
		if (job.name) names.add(jobName(job.name));
		if (job.file && /\.3mf$/i.test(job.file)) {
			names.add(jobName(job.file));
			const path = job.file.replace(/^\/(sdcard|media\/usb0)\//, "/");
			folders.add(posix.dirname(posix.join("/", path)));
		}
		if (names.size === 0) return null;

		for (const folder of folders) {
			const entries = await this.files.list(folder).catch((error: unknown) => {
				if (error instanceof BambuError && error.code === "FILE_NOT_FOUND") {
					return [];
				}
				throw error;
			});
			const [match] = entries
				.filter(
					(entry) =>
						entry.type === "file" &&
						/\.3mf$/i.test(entry.name) &&
						names.has(jobName(entry.name)),
				)
				.sort((a, b) => Number(b.modifiedAt ?? 0) - Number(a.modifiedAt ?? 0));
			if (!match) continue;
			const { plates } = await readProject(
				await this.files.download(match.path),
			);
			const plate =
				plates.find((p) => p.index === job.plate) ??
				(plates.length === 1 ? plates[0] : undefined);
			if (plate) return { file: match.path, plate };
		}
		return null;
	}

	/** Sets the speed preset. */
	async setSpeed(level: SpeedLevel): Promise<void> {
		await this.publish(commands.setSpeed(level));
	}

	/**
	 * Turns a light on or off, or makes it flash.
	 *
	 * @example
	 * ```ts
	 * await printer.setLight("chamber_light", true);
	 * ```
	 */
	async setLight(
		node: LightNode,
		mode: boolean | LightMode,
		flash?: FlashOptions,
	): Promise<void> {
		const resolved: LightMode =
			typeof mode === "boolean" ? (mode ? "on" : "off") : mode;
		await this.publish(commands.setLight(node, resolved, flash));
	}

	/**
	 * Runs one or more lines of G-code. Newer firmware only accepts this with
	 * Developer Mode on.
	 */
	async sendGcode(lines: string | readonly string[]): Promise<void> {
		await this.publish(commands.gcode(lines));
	}

	/**
	 * Sets the nozzle target temperature in °C. On dual-nozzle printers, pass
	 * `nozzle` (as in {@link NozzleStatus.id}) to heat one that isn't active.
	 */
	async setNozzleTemperature(
		celsius: number,
		options: { nozzle?: number } = {},
	): Promise<void> {
		await this.publish(
			commands.setNozzleTemperature(celsius, this.#nozzle(options.nozzle)),
		);
	}

	/** Sets the bed target temperature in °C. */
	async setBedTemperature(celsius: number): Promise<void> {
		await this.publish(commands.setBedTemperature(celsius));
	}

	/**
	 * Sets the chamber target temperature in °C. Pass 0 to turn the heater off.
	 *
	 * @throws {BambuError} `NOT_SUPPORTED` on models without a chamber heater.
	 */
	async setChamberTemperature(celsius: number): Promise<void> {
		await this.publish(commands.setChamberTemperature(this.model, celsius));
	}

	/**
	 * Sets where the airflow goes. {@link AirDuctStatus.availableModes} lists
	 * what this printer accepts.
	 */
	async setAirDuct(mode: AirDuctMode): Promise<void> {
		if (!this.model.airDuct) {
			throw notSupported(
				`The ${this.model.name} doesn't have switchable airflow.`,
			);
		}
		await this.publish(commands.setAirDuct(mode));
	}

	/** Sets the speed of an attached Bambu Lab air purifier. */
	async setAirPurifier(gear: AirPurifierGear): Promise<void> {
		await this.publish(commands.setAirPurifier(gear));
	}

	/** Sets a fan's speed in percent. */
	async setFan(fan: FanName, percent: number): Promise<void> {
		await this.publish(commands.setFan(fan, percent));
	}

	/** Homes all axes. */
	async home(): Promise<void> {
		await this.publish(commands.home());
	}

	/**
	 * Moves the axes by a distance in millimetres. Home the printer first:
	 * without that it can't tell where the limits are.
	 *
	 * @example
	 * ```ts
	 * await printer.move({ x: 10, z: 5 });
	 * ```
	 */
	async move(distance: Move): Promise<void> {
		await this.publish(commands.move(distance));
	}

	/**
	 * Pushes filament out of the nozzle, or pulls it back if `millimetres` is
	 * negative.
	 *
	 * @throws {BambuError} If the nozzle is below 170 °C.
	 */
	async extrude(
		millimetres: number,
		options: { nozzle?: number } = {},
	): Promise<void> {
		const id = this.#nozzle(options.nozzle);
		const nozzle = this.status.nozzles.find((n) =>
			id === undefined ? n.active : n.id === id,
		);
		const current = nozzle?.temperature.current ?? null;
		if (current !== null && current < MIN_EXTRUDE_TEMPERATURE) {
			throw new BambuError(
				"INVALID_ARGUMENT",
				`The nozzle is at ${Math.round(current)} °C. Heat it to at least ${MIN_EXTRUDE_TEMPERATURE} °C first.`,
			);
		}
		await this.publish(commands.extrude(millimetres, id));
	}

	/**
	 * Runs the printer's calibration, the same as from its touchscreen. Make
	 * sure the build plate is on and empty.
	 */
	async calibrate(steps: CalibrationSteps): Promise<void> {
		await this.publish(commands.calibrate(steps));
	}

	/**
	 * Changes settings from the printer's own menus. Read them from
	 * {@link PrinterStatus.settings}.
	 *
	 * @example
	 * ```ts
	 * await printer.updateSettings({ promptSound: false, autoRefill: true });
	 * ```
	 *
	 * @throws {BambuError} `NOT_SUPPORTED` if this printer doesn't have one of
	 *   the settings. Nothing is changed in that case.
	 */
	async updateSettings(changes: SettingsUpdate): Promise<void> {
		const { settings } = this.status;
		for (const key of Object.keys(changes) as (keyof SettingsUpdate)[]) {
			if (changes[key] !== undefined && settings[key] === null) {
				throw notSupported(
					`This printer doesn't report a "${key}" setting, so it can't be changed.`,
				);
			}
		}
		for (const command of commands.updateSettings(
			this.model,
			changes,
			settings,
		)) {
			await this.publish(command);
		}
	}

	/** Sounds or silences the buzzer on H2 series printers. */
	async setBuzzer(mode: "silent" | "alarm" | "beeping"): Promise<void> {
		await this.publish(commands.setBuzzer(mode));
	}

	/** Dismisses the current print error. Does nothing if there isn't one. */
	async clearPrintError(): Promise<void> {
		const { print_error, subtask_id } = this.#raw;
		if (!print_error) return;
		await this.publish(commands.clearPrintError(print_error, subtask_id));
	}

	/** Turns recording video of prints on or off. */
	async setRecording(enabled: boolean): Promise<void> {
		await this.publish(commands.setRecording(enabled));
	}

	/** Turns timelapses on or off for the current print. */
	async setTimelapse(enabled: boolean): Promise<void> {
		await this.publish(commands.setTimelapse(enabled));
	}

	/** Sets the camera resolution, e.g. `"720p"` or `"1080p"`. */
	async setCameraResolution(resolution: string): Promise<void> {
		await this.publish(commands.setCameraResolution(resolution));
	}

	/**
	 * Picks the camera the live view shows. `status.camera.available` lists
	 * what this printer has.
	 */
	async switchCamera(camera: CameraName): Promise<void> {
		if (!this.status.camera.available.includes(camera)) {
			throw notSupported(`This printer doesn't report a "${camera}" camera.`);
		}
		await this.publish(commands.switchCamera(camera));
	}

	/**
	 * Moves the hotend rack while the printer isn't printing. On the H2C, `a`
	 * and `b` raise either row; other models move the rack `up` or `down`.
	 */
	async moveHotendRack(
		position: "up" | "down" | "a" | "b" | "center",
	): Promise<void> {
		if (this.model.rackSlots === 0) {
			throw notSupported(`The ${this.model.name} doesn't have a hotend rack.`);
		}
		const { state } = this.status;
		if (state === "printing" || state === "preparing" || state === "paused") {
			throw new BambuError(
				"INVALID_ARGUMENT",
				"The hotend rack can't be moved during a print.",
			);
		}
		await this.publish(commands.moveHotendRack(position));
	}

	/** Skips objects in the running print by their slicer ids. */
	async skipObjects(ids: readonly number[]): Promise<void> {
		await this.publish(commands.skipObjects(ids));
	}

	/**
	 * Loads filament from a tray.
	 *
	 * @param tray - Tray id ({@link TrayStatus.id}), or its unit and slot.
	 * @param options - `temperature` is the nozzle temperature to load at.
	 *   Defaults to the middle of the filament's recommended range.
	 */
	async loadFilament(
		tray: number | TrayLocation,
		options: { temperature?: number } = {},
	): Promise<void> {
		const location = this.#locate(tray);
		const target =
			options.temperature ?? midpoint(this.#findTray(location)) ?? 220;
		const loaded = this.#trayById(this.status.ams.activeTray);
		await this.publish(
			commands.loadFilament(location, {
				current: midpoint(loaded) ?? target,
				target,
			}),
		);
	}

	/**
	 * Unloads the filament in the nozzle. On dual-nozzle printers, pass
	 * `nozzle` to unload one that isn't active.
	 */
	async unloadFilament(options: { nozzle?: number } = {}): Promise<void> {
		const nozzle = this.#nozzle(options.nozzle);
		const { ams, nozzles } = this.status;
		const id =
			nozzle === undefined
				? ams.activeTray
				: (nozzles.find((n) => n.id === nozzle)?.tray ?? null);
		const temperature = midpoint(this.#trayById(id)) ?? 220;
		await this.publish(
			commands.unloadFilament(id === null ? 255 : this.#locate(id).unit, {
				current: temperature,
				target: temperature,
			}),
		);
	}

	/**
	 * Answers the printer when a filament change needs you: `resume` tries
	 * again, `done` confirms that filament came out of the nozzle, and
	 * `abort` gives up.
	 */
	async amsControl(action: AmsControlAction): Promise<void> {
		await this.publish(commands.amsControl(action));
	}

	/** Reads the RFID tag of the spool in an AMS tray again. */
	async readTrayTag(tray: number | TrayLocation): Promise<void> {
		await this.publish(commands.readTrayTag(this.#locate(tray)));
	}

	/**
	 * Dries the filament in an AMS 2 Pro, AMS HT, or a built-in AMS.
	 *
	 * @param unit - AMS unit id ({@link AmsUnitStatus.id}).
	 * @param options - Temperature in °C and time in hours. They default to
	 *   what suits every spool in the unit, if the spools say.
	 *
	 * @example
	 * ```ts
	 * await printer.startDrying(128, { temperature: 65, hours: 8 });
	 * ```
	 *
	 * @throws {BambuError} `NOT_SUPPORTED` if the unit can't dry, or the
	 *   printer's firmware only allows starting it from the touchscreen.
	 */
	async startDrying(
		unit: number,
		options: Partial<DryingOptions> = {},
	): Promise<void> {
		const ams = this.#dryer(unit);
		const max = ams.type === "ams_2_pro" ? 65 : 85;
		const spools = ams.trays.flatMap((tray) => tray.drying ?? []);
		const temperature =
			options.temperature ??
			(spools.length > 0
				? Math.min(max, ...spools.map((spool) => spool.temperature))
				: undefined);
		const hours =
			options.hours ??
			(spools.length > 0
				? Math.min(24, Math.max(...spools.map((spool) => spool.hours)))
				: undefined);
		if (temperature === undefined || hours === undefined) {
			throw new BambuError(
				"INVALID_ARGUMENT",
				"Pass `temperature` and `hours`: the spools in this AMS don't say how to dry them.",
			);
		}
		if (temperature > max) {
			throw new BambuError(
				"INVALID_ARGUMENT",
				`This AMS dries at up to ${max} °C; got ${temperature}.`,
			);
		}
		await this.publish(
			commands.startDrying(unit, { ...options, temperature, hours }),
		);
	}

	/** Stops drying. */
	async stopDrying(unit: number): Promise<void> {
		this.#dryer(unit);
		await this.publish(commands.stopDrying(unit));
	}

	/**
	 * Tells the printer what filament is in a tray. Waits for the printer to
	 * accept it.
	 *
	 * @param tray - Tray id ({@link TrayStatus.id}), its unit and slot, or
	 *   `"external"` for the spool holder.
	 *
	 * @throws {CommandError} If the printer refuses, e.g. while printing.
	 */
	async setTrayFilament(
		tray: number | Parameters<typeof commands.setTrayFilament>[0],
		filament: TrayFilament,
	): Promise<void> {
		let location: TrayLocation;
		if (tray === "external") location = { unit: 255, slot: 0 };
		else if (typeof tray === "object" && "external" in tray) {
			location = { unit: tray.external, slot: 0 };
		} else location = this.#locate(tray);

		const command = commands.setTrayFilament(location, filament);
		await this.request(command);
		const { nozzles, ams } = this.status;
		const feeds = ams.units.find((unit) => unit.id === location.unit)?.nozzle;
		const nozzle =
			nozzles.find((n) => n.id === feeds) ?? nozzles.find((n) => n.active);
		await this.publish(
			commands.resetPressureAdvance(
				location,
				String(command.print?.tray_info_idx),
				nozzle?.diameter ?? undefined,
			),
		);
	}

	/** Checks a nozzle id. Single-nozzle printers don't take one in commands. */
	#nozzle(id: number | undefined): number | undefined {
		if (id === undefined) return undefined;
		if (!Number.isInteger(id) || id < 0 || id >= this.model.nozzles) {
			throw new BambuError(
				"INVALID_ARGUMENT",
				`The ${this.model.name} doesn't have a nozzle ${id}.`,
			);
		}
		return this.model.nozzles > 1 ? id : undefined;
	}

	/** Finds the unit and slot behind a tray id. */
	#locate(tray: number | TrayLocation): TrayLocation {
		if (typeof tray !== "number") return tray;
		if (!Number.isInteger(tray) || tray < 0 || tray > 255) {
			throw new BambuError(
				"INVALID_ARGUMENT",
				`Tray ids are whole numbers from 0 to 255; got ${tray}.`,
			);
		}
		// Single-nozzle printers report their only external spool as 254 on
		// older firmware, but commands always call it 255.
		if (
			tray === 254 &&
			this.model.nozzles === 1 &&
			this.model.rackSlots === 0
		) {
			return { unit: 255, slot: 0 };
		}
		// The printer's own report knows best which unit a tray belongs to.
		for (const unit of this.status.ams.units) {
			const match = unit.trays.find((t) => t.id === tray);
			if (match) return { unit: unit.id, slot: match.slot };
		}
		return trayLocation(tray);
	}

	#findTray({ unit, slot }: TrayLocation): TrayStatus | undefined {
		const { units, external } = this.status.ams;
		if (isExternal(unit)) {
			return (
				external.find((tray) => tray.id === unit) ??
				(external.length === 1 ? external[0] : undefined)
			);
		}
		return units
			.find((u) => u.id === unit)
			?.trays.find((tray) => tray.slot === slot);
	}

	#trayById(id: number | null): TrayStatus | undefined {
		return id === null ? undefined : this.#findTray(this.#locate(id));
	}

	/** Finds an AMS unit, making sure it can dry and be told to. */
	#dryer(id: number): AmsUnitStatus {
		const unit = this.status.ams.units.find((u) => u.id === id);
		if (!unit) {
			throw new BambuError(
				"INVALID_ARGUMENT",
				`The printer doesn't report an AMS unit ${id}.`,
			);
		}
		if (!unit.drying) {
			throw notSupported(`AMS unit ${id} can't dry filament.`);
		}
		// These accept the command but ignore it, unless the firmware lists it.
		const gated: readonly string[] = ["A1", "A1_MINI", "P1P", "P1S"];
		if (gated.includes(this.model.id) && !flag(this.#raw.fun2, 5)) {
			throw notSupported(
				"This printer's firmware only allows drying to be started and stopped on its touchscreen.",
			);
		}
		return unit;
	}

	async #open(generation: number): Promise<void> {
		await this.#teardown(
			new ConnectionError("The connection was replaced.", {
				code: "NOT_CONNECTED",
			}),
		);
		if (generation !== this.#generation) {
			throw new ConnectionError("disconnect() was called.", {
				code: "NOT_CONNECTED",
			});
		}

		const timeout = this.#options.connectTimeout ?? 10_000;
		const reconnect = this.#options.reconnect ?? true;
		const reconnectDelay =
			typeof reconnect === "object" ? (reconnect.delay ?? 5000) : 5000;

		const client = mqtt.connect({
			protocol: "mqtts",
			host: this.host,
			port: this.#options.port ?? 8883,
			username: "bblp",
			password: this.#accessCode,
			clientId: `bambu-js_${randomBytes(4).toString("hex")}`,
			rejectUnauthorized: false,
			...(this.model.maxTlsVersion
				? { maxVersion: this.model.maxTlsVersion }
				: {}),
			connectTimeout: timeout,
			reconnectPeriod: reconnect === false ? 0 : reconnectDelay,
			// A busy or booting printer can refuse a login for a moment. Rejected
			// access codes do end the session, in the "error" handler below.
			reconnectOnConnackError: true,
			// Never send a command late: a queued "stop" replayed after a
			// reconnect could cancel the next print.
			queueQoSZero: false,
		});
		this.#client = client;

		const isCurrent = () => this.#client === client;
		const reportTopic = `device/${this.serial}/report`;
		let up = false;

		client.on("connect", () => {
			client.subscribe(reportTopic, { qos: 0 }, (error) => {
				if (!isCurrent()) return;
				if (error) {
					this.#emitError(
						new ConnectionError(
							`Couldn't subscribe to printer reports: ${error.message}`,
							{ cause: error },
						),
					);
					return;
				}
				up = true;
				this.#emit("connect");
				this.publish(commands.pushAll()).catch(() => {});
			});
		});
		client.on("message", (topic, payload) => {
			if (isCurrent() && topic === reportTopic) this.#handleMessage(payload);
		});
		client.on("reconnect", () => {
			if (isCurrent()) this.#emit("reconnecting");
		});
		client.on("close", () => {
			if (!isCurrent()) return;
			this.#rejectPending(
				new ConnectionError("The connection to the printer was lost.", {
					code: "NOT_CONNECTED",
				}),
			);
			if (up) {
				up = false;
				this.#emit("disconnect");
			}
			if (reconnect === false && this.#established) {
				void this.#teardown();
				this.#emit("close");
			}
		});
		client.on("error", (error) => {
			if (!isCurrent() || !this.#established) return;
			const wrapped = this.#wrapMqttError(error);
			if (wrapped.code === "AUTHENTICATION_FAILED") {
				// Retrying with the same code will never work.
				void this.#teardown();
				this.#emit("close");
			}
			this.#emitError(wrapped);
		});

		try {
			await new Promise<void>((resolve, reject) => {
				const finish = (reason?: BambuError | typeof SUPERSEDED) => {
					clearTimeout(timer);
					this.#internal.off("status", onStatus);
					client.off("error", onError);
					client.off("close", onClose);
					this.#cancelConnect = undefined;
					if (reason === undefined) resolve();
					else reject(reason);
				};
				const timer = setTimeout(() => {
					finish(
						new TimeoutError(
							`The printer at ${this.host} didn't send its status within ${timeout} ms.`,
						),
					);
				}, timeout);
				const onStatus = () => finish();
				const onError = (error: Error) => finish(this.#wrapMqttError(error));
				const onClose = () => {
					if (reconnect !== false) return;
					finish(
						new ConnectionError(
							`The connection to ${this.host} closed before the printer sent its status.`,
						),
					);
				};
				this.#cancelConnect = finish;
				this.#internal.on("status", onStatus);
				client.on("error", onError);
				client.on("close", onClose);
			});
		} catch (error) {
			if (isCurrent()) {
				await this.#teardown(
					new ConnectionError("The connection attempt failed.", {
						code: "NOT_CONNECTED",
					}),
				);
			}
			throw error;
		}

		this.#established = true;
		this.getVersion().catch(() => {});
	}

	async #send(command: Command, sequenceId: string): Promise<void> {
		const client = this.#client;
		if (!client?.connected) {
			throw new ConnectionError(NOT_CONNECTED, { code: "NOT_CONNECTED" });
		}
		const payload: Command = {};
		for (const [section, body] of Object.entries(command)) {
			payload[section] = { sequence_id: sequenceId, ...body };
		}
		try {
			await client.publishAsync(
				`device/${this.serial}/request`,
				JSON.stringify(payload),
				{ qos: 0 },
			);
		} catch (error) {
			throw new ConnectionError(
				`Couldn't send the command: ${errorMessage(error)}`,
				{ cause: error },
			);
		}
	}

	#nextSequence(): string {
		this.#sequence = (this.#sequence + 1) % 1_000_000_000;
		return String(this.#sequence);
	}

	#handleMessage(payload: Buffer): void {
		let message: ReportMessage;
		try {
			// Some firmware sends file names in Latin-1.
			const text = payload.toString(isUtf8(payload) ? "utf8" : "latin1");
			message = JSON.parse(text) as ReportMessage;
		} catch (error) {
			this.#emitError(
				new BambuError(
					"CONNECTION_FAILED",
					`The printer sent a message that isn't valid JSON: ${errorMessage(error)}`,
					{ cause: error },
				),
			);
			return;
		}
		if (typeof message !== "object" || message === null) return;

		this.#internal.emit("report", message);
		this.#emit("report", message);

		const print = message.print;
		if (print && typeof print === "object" && isStatusReport(print)) {
			const previous = this.status;
			const isFirst = previous.gcodeState === null;
			this.#raw = mergeReport(this.#raw, print);
			this.#status = undefined;
			const status = this.status;
			this.#internal.emit("status", status);
			this.#emit("status", status, previous);
			if (status.state !== previous.state) {
				this.#emit("stateChange", status.state, previous.state);
			}
			if (isFirst) return;
			const known = new Set(previous.hms.map((alert) => alert.code));
			for (const alert of status.hms) {
				if (!known.has(alert.code)) this.#emit("alert", alert);
			}
			const { printError } = status;
			if (printError && printError.code !== previous.printError?.code) {
				this.#emit("printError", printError);
			}
		}
	}

	#wrapMqttError(error: Error): BambuError {
		if (error instanceof BambuError) return error;
		const code = (error as { code?: unknown }).code;
		if (code === 4 || code === 5 || code === 134 || code === 135) {
			return new ConnectionError(
				`The printer at ${this.host} rejected the access code.`,
				{ cause: error, code: "AUTHENTICATION_FAILED" },
			);
		}
		return new ConnectionError(
			`Connection to ${this.host} failed: ${error.message}`,
			{ cause: error },
		);
	}

	/**
	 * Emits an event without letting a throwing listener break the MQTT
	 * client's message handling. The exception is rethrown on its own tick,
	 * the same as an unhandled error anywhere else.
	 */
	#emit<K extends keyof PrinterEvents>(
		event: K,
		...args: PrinterEvents[K]
	): void {
		try {
			(this.emit as (event: K, ...args: PrinterEvents[K]) => boolean)(
				event,
				...args,
			);
		} catch (error) {
			queueMicrotask(() => {
				throw error;
			});
		}
	}

	#emitError(error: BambuError): void {
		if (this.listenerCount("error") > 0) this.#emit("error", error);
	}

	#rejectPending(error: BambuError): void {
		for (const fail of [...this.#pending]) fail(error);
	}

	/** Drops the current client, rejecting anything waiting on it. */
	async #teardown(reason?: BambuError): Promise<void> {
		const client = this.#client;
		this.#client = undefined;
		this.#established = false;
		if (reason) {
			this.#cancelConnect?.(reason);
			this.#rejectPending(reason);
		}
		if (!client) return;
		client.removeAllListeners();
		client.on("error", () => {});
		await client.endAsync(true).catch(() => {});
	}
}
