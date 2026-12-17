import { BambuError } from "./errors";

/** Every printer model this library knows about. */
export type PrinterModel =
	| "A1"
	| "A1_MINI"
	| "A2L"
	| "P1P"
	| "P1S"
	| "P2S"
	| "X1"
	| "X1C"
	| "X1E"
	| "X2D"
	| "H2D"
	| "H2D_PRO"
	| "H2S"
	| "H2C";

/** A product line. Models in the same series share most protocol behaviour. */
export type PrinterSeries = "A" | "P" | "X" | "H";

/**
 * How the camera is exposed on the LAN.
 *
 * - `jpeg`: a TLS socket on port 6000 that sends one JPEG at a time.
 * - `rtsp`: an RTSPS stream on port 322. Reading it needs `ffmpeg`, and
 *   "LAN Mode Liveview" must be switched on at the printer.
 */
export type CameraTransport = "jpeg" | "rtsp";

/** Named lights that can be switched with `setLight()`. */
export type LightNode = "chamber_light" | "chamber_light2" | "work_light";

/** Static facts about a printer model. */
export interface ModelInfo {
	/** Identifier used throughout this library, e.g. `"P1S"`. */
	readonly id: PrinterModel;
	/** Marketing name, e.g. `"P1S"` or `"A1 mini"`. */
	readonly name: string;
	readonly series: PrinterSeries;
	/**
	 * Codes the printer uses for itself: the `DevModel` value it announces over
	 * SSDP, and the `printer_model_id` the slicer writes into 3MF files.
	 */
	readonly codes: readonly string[];
	/** The first three characters of serial numbers for this model, where known. */
	readonly serialPrefixes: readonly string[];
	readonly nozzles: 1 | 2;
	readonly enclosed: boolean;
	/** Whether the printer reports a real chamber temperature. */
	readonly chamberSensor: boolean;
	readonly camera: CameraTransport;
	/** Light nodes the printer is known to accept. */
	readonly lights: readonly LightNode[];
	/** Build volume in millimetres, `[x, y, z]`. */
	readonly buildVolume: readonly [number, number, number];
	/**
	 * How the `project_file` command refers to files uploaded over FTPS.
	 *
	 * - `sdcard`: `file:///sdcard/<path>`
	 * - `usb`: `file:///media/usb0/<path>`
	 * - `ftp`: `ftp:///<path>`
	 */
	readonly printUrlScheme: "sdcard" | "usb" | "ftp";
	/**
	 * Highest TLS version the firmware handles reliably. Some firmware hangs on
	 * a TLS 1.3 handshake, so the library caps the connection when this is set.
	 */
	readonly maxTlsVersion?: "TLSv1.2";
}

const MODELS = {
	A1_MINI: {
		id: "A1_MINI",
		name: "A1 mini",
		series: "A",
		codes: ["N1"],
		serialPrefixes: ["030"],
		nozzles: 1,
		enclosed: false,
		chamberSensor: false,
		camera: "jpeg",
		lights: ["chamber_light"],
		buildVolume: [180, 180, 180],
		printUrlScheme: "sdcard",
	},
	A1: {
		id: "A1",
		name: "A1",
		series: "A",
		codes: ["N2S"],
		serialPrefixes: ["039"],
		nozzles: 1,
		enclosed: false,
		chamberSensor: false,
		camera: "jpeg",
		lights: ["chamber_light"],
		buildVolume: [256, 256, 256],
		printUrlScheme: "sdcard",
	},
	A2L: {
		id: "A2L",
		name: "A2L",
		series: "A",
		codes: ["N9"],
		serialPrefixes: [],
		nozzles: 1,
		enclosed: false,
		chamberSensor: false,
		camera: "jpeg",
		lights: ["chamber_light"],
		buildVolume: [330, 320, 325],
		printUrlScheme: "ftp",
	},
	P1P: {
		id: "P1P",
		name: "P1P",
		series: "P",
		codes: ["C11"],
		serialPrefixes: ["01S"],
		nozzles: 1,
		enclosed: false,
		chamberSensor: false,
		camera: "jpeg",
		lights: ["chamber_light"],
		buildVolume: [256, 256, 256],
		printUrlScheme: "sdcard",
	},
	P1S: {
		id: "P1S",
		name: "P1S",
		series: "P",
		codes: ["C12"],
		serialPrefixes: ["01P"],
		nozzles: 1,
		enclosed: true,
		chamberSensor: false,
		camera: "jpeg",
		lights: ["chamber_light"],
		buildVolume: [256, 256, 256],
		printUrlScheme: "sdcard",
	},
	P2S: {
		id: "P2S",
		name: "P2S",
		series: "P",
		codes: ["N7"],
		serialPrefixes: [],
		nozzles: 1,
		enclosed: true,
		chamberSensor: true,
		camera: "rtsp",
		lights: ["chamber_light"],
		buildVolume: [256, 256, 256],
		printUrlScheme: "ftp",
		maxTlsVersion: "TLSv1.2",
	},
	X1: {
		id: "X1",
		name: "X1",
		series: "X",
		codes: ["BL-P002", "3DPrinter-X1"],
		serialPrefixes: [],
		nozzles: 1,
		enclosed: true,
		chamberSensor: true,
		camera: "rtsp",
		lights: ["chamber_light", "work_light"],
		buildVolume: [256, 256, 256],
		printUrlScheme: "sdcard",
	},
	X1C: {
		id: "X1C",
		name: "X1 Carbon",
		series: "X",
		codes: ["BL-P001", "3DPrinter-X1-Carbon"],
		serialPrefixes: ["00M"],
		nozzles: 1,
		enclosed: true,
		chamberSensor: true,
		camera: "rtsp",
		lights: ["chamber_light", "work_light"],
		buildVolume: [256, 256, 256],
		printUrlScheme: "sdcard",
	},
	X1E: {
		id: "X1E",
		name: "X1E",
		series: "X",
		codes: ["C13"],
		serialPrefixes: ["03W"],
		nozzles: 1,
		enclosed: true,
		chamberSensor: true,
		camera: "rtsp",
		lights: ["chamber_light", "work_light"],
		buildVolume: [256, 256, 256],
		printUrlScheme: "sdcard",
	},
	X2D: {
		id: "X2D",
		name: "X2D",
		series: "X",
		codes: ["N6"],
		serialPrefixes: [],
		nozzles: 2,
		enclosed: true,
		chamberSensor: true,
		camera: "rtsp",
		lights: ["chamber_light", "work_light"],
		buildVolume: [256, 256, 261],
		printUrlScheme: "ftp",
	},
	H2D: {
		id: "H2D",
		name: "H2D",
		series: "H",
		codes: ["O1D"],
		serialPrefixes: ["094"],
		nozzles: 2,
		enclosed: true,
		chamberSensor: true,
		camera: "rtsp",
		lights: ["chamber_light", "chamber_light2", "work_light"],
		buildVolume: [350, 320, 325],
		printUrlScheme: "usb",
	},
	H2D_PRO: {
		id: "H2D_PRO",
		name: "H2D Pro",
		series: "H",
		codes: ["O1E"],
		serialPrefixes: [],
		nozzles: 2,
		enclosed: true,
		chamberSensor: true,
		camera: "rtsp",
		lights: ["chamber_light", "chamber_light2", "work_light"],
		buildVolume: [350, 320, 325],
		printUrlScheme: "usb",
	},
	H2S: {
		id: "H2S",
		name: "H2S",
		series: "H",
		codes: ["O1S"],
		serialPrefixes: [],
		nozzles: 1,
		enclosed: true,
		chamberSensor: true,
		camera: "rtsp",
		lights: ["chamber_light", "work_light"],
		buildVolume: [340, 320, 340],
		printUrlScheme: "usb",
	},
	H2C: {
		id: "H2C",
		name: "H2C",
		series: "H",
		codes: ["O1C2"],
		serialPrefixes: [],
		nozzles: 2,
		enclosed: true,
		chamberSensor: true,
		camera: "rtsp",
		lights: ["chamber_light", "chamber_light2", "work_light"],
		buildVolume: [330, 320, 325],
		printUrlScheme: "ftp",
	},
} as const satisfies Record<PrinterModel, ModelInfo>;

/** Facts about every supported model, keyed by {@link PrinterModel}. */
export const models: Readonly<Record<PrinterModel, ModelInfo>> = MODELS;

/** All supported model ids. */
export const supportedModels: readonly PrinterModel[] = Object.keys(
	MODELS,
) as PrinterModel[];

/** Returns `true` if `value` is a supported {@link PrinterModel} id. */
export function isPrinterModel(value: unknown): value is PrinterModel {
	return typeof value === "string" && Object.hasOwn(MODELS, value);
}

/**
 * Looks up a model by id, by the printer's own model code (`"C12"`,
 * `"BL-P001"`, ...), or by marketing name (`"A1 mini"`, case-insensitive).
 * Returns `undefined` if nothing matches.
 */
export function findModel(query: string): ModelInfo | undefined {
	const needle = query.trim();
	if (isPrinterModel(needle)) return MODELS[needle];
	const lower = needle.toLowerCase();
	return Object.values<ModelInfo>(MODELS).find(
		(model) =>
			model.codes.some((code) => code.toLowerCase() === lower) ||
			model.name.toLowerCase() === lower,
	);
}

/**
 * Guesses the model from a serial number's prefix. Only some prefixes are
 * known, so this returns `undefined` for newer models; pass `model`
 * explicitly in that case.
 */
export function modelFromSerial(serial: string): ModelInfo | undefined {
	const prefix = serial.trim().slice(0, 3).toUpperCase();
	return Object.values<ModelInfo>(MODELS).find((model) =>
		model.serialPrefixes.includes(prefix),
	);
}

/** @internal Resolves the `model` option, falling back to the serial number. */
export function resolveModel(
	model: PrinterModel | string | undefined,
	serial: string,
): ModelInfo {
	if (model !== undefined) {
		const found = findModel(model);
		if (!found) {
			throw new BambuError(
				"UNKNOWN_MODEL",
				`Unknown printer model "${model}". Supported models: ${supportedModels.join(", ")}.`,
			);
		}
		return found;
	}
	const fromSerial = modelFromSerial(serial);
	if (!fromSerial) {
		throw new BambuError(
			"UNKNOWN_MODEL",
			`Couldn't tell the printer model from serial "${serial}". Pass the \`model\` option (one of ${supportedModels.join(", ")}).`,
		);
	}
	return fromSerial;
}
