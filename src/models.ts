import { BambuError } from "./errors";

/** Every printer model this library knows about. */
export type PrinterModel =
	| "A1"
	| "A1_MINI"
	| "A2L"
	| "P1P"
	| "P1S"
	| "P2S"
	| "P3C"
	| "X1"
	| "X1C"
	| "X1E"
	| "X2D"
	| "H2D"
	| "H2D_PRO"
	| "H2S"
	| "H2C"
	| "H3C";

/** A product line. Models in the same series share most protocol behavior. */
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
export type LightNode =
	"chamber_light" | "chamber_light2" | "heatbed_light" | "work_light";

/** Fans that can be set with `setFan()`. */
export type FanName =
	"partCooling" | "auxiliary" | "secondaryAuxiliary" | "chamber";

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
	/** The first three characters of serial numbers for this model. */
	readonly serialPrefixes: readonly string[];
	/** How many nozzles sit on the toolhead at once. */
	readonly nozzles: 1 | 2;
	/**
	 * How many hotends the hotend rack holds, on printers that swap hotends
	 * during a print. 0 on every other model.
	 */
	readonly rackSlots: number;
	readonly enclosed: boolean;
	/** Whether the printer reports a real chamber temperature. */
	readonly chamberSensor: boolean;
	/** Whether the printer reports its door being open. */
	readonly doorSensor: boolean;
	/** Whether the printer has switchable airflow; see `setAirDuct()`. */
	readonly airDuct: boolean;
	/** Fans the printer can have. Some are optional accessories. */
	readonly fans: readonly FanName[];
	/**
	 * Highest temperatures the printer accepts, in °C. `chamber` is `null` on
	 * models without a chamber heater.
	 */
	readonly maxTemperatures: {
		readonly nozzle: number;
		readonly bed: number;
		readonly chamber: number | null;
	};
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
		rackSlots: 0,
		enclosed: false,
		chamberSensor: false,
		doorSensor: false,
		airDuct: false,
		fans: ["partCooling"],
		maxTemperatures: { nozzle: 300, bed: 80, chamber: null },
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
		rackSlots: 0,
		enclosed: false,
		chamberSensor: false,
		doorSensor: false,
		airDuct: false,
		fans: ["partCooling"],
		maxTemperatures: { nozzle: 300, bed: 100, chamber: null },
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
		serialPrefixes: ["26A"],
		nozzles: 1,
		rackSlots: 0,
		enclosed: false,
		chamberSensor: false,
		doorSensor: false,
		airDuct: false,
		fans: ["partCooling"],
		maxTemperatures: { nozzle: 300, bed: 80, chamber: null },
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
		rackSlots: 0,
		enclosed: false,
		chamberSensor: false,
		doorSensor: false,
		airDuct: false,
		fans: ["partCooling", "auxiliary", "chamber"],
		maxTemperatures: { nozzle: 300, bed: 100, chamber: null },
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
		rackSlots: 0,
		enclosed: true,
		chamberSensor: false,
		doorSensor: false,
		airDuct: false,
		fans: ["partCooling", "auxiliary", "chamber"],
		maxTemperatures: { nozzle: 300, bed: 100, chamber: null },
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
		serialPrefixes: ["22E"],
		nozzles: 1,
		rackSlots: 0,
		enclosed: true,
		chamberSensor: true,
		doorSensor: true,
		airDuct: true,
		fans: ["partCooling", "auxiliary", "secondaryAuxiliary"],
		maxTemperatures: { nozzle: 300, bed: 110, chamber: null },
		camera: "rtsp",
		lights: ["chamber_light"],
		buildVolume: [256, 256, 256],
		printUrlScheme: "ftp",
		maxTlsVersion: "TLSv1.2",
	},
	P3C: {
		id: "P3C",
		name: "P3C",
		series: "P",
		codes: ["N11"],
		serialPrefixes: ["331"],
		nozzles: 1,
		rackSlots: 7,
		enclosed: true,
		chamberSensor: true,
		doorSensor: true,
		airDuct: true,
		fans: ["partCooling", "auxiliary", "secondaryAuxiliary", "chamber"],
		maxTemperatures: { nozzle: 300, bed: 110, chamber: null },
		camera: "rtsp",
		lights: ["chamber_light"],
		buildVolume: [256, 256, 260],
		printUrlScheme: "ftp",
		maxTlsVersion: "TLSv1.2",
	},
	X1: {
		id: "X1",
		name: "X1",
		series: "X",
		codes: ["BL-P002", "3DPrinter-X1"],
		serialPrefixes: ["00W"],
		nozzles: 1,
		rackSlots: 0,
		enclosed: true,
		chamberSensor: true,
		doorSensor: true,
		airDuct: false,
		fans: ["partCooling", "auxiliary", "chamber"],
		maxTemperatures: { nozzle: 300, bed: 120, chamber: null },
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
		rackSlots: 0,
		enclosed: true,
		chamberSensor: true,
		doorSensor: true,
		airDuct: false,
		fans: ["partCooling", "auxiliary", "chamber"],
		maxTemperatures: { nozzle: 300, bed: 120, chamber: null },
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
		rackSlots: 0,
		enclosed: true,
		chamberSensor: true,
		doorSensor: true,
		airDuct: false,
		fans: ["partCooling", "auxiliary", "chamber"],
		maxTemperatures: { nozzle: 320, bed: 110, chamber: 60 },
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
		serialPrefixes: ["20P"],
		nozzles: 2,
		rackSlots: 0,
		enclosed: true,
		chamberSensor: true,
		doorSensor: true,
		airDuct: true,
		fans: ["partCooling", "auxiliary", "secondaryAuxiliary", "chamber"],
		maxTemperatures: { nozzle: 300, bed: 120, chamber: 65 },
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
		rackSlots: 0,
		enclosed: true,
		chamberSensor: true,
		doorSensor: true,
		airDuct: true,
		fans: ["partCooling", "auxiliary", "chamber"],
		maxTemperatures: { nozzle: 350, bed: 120, chamber: 65 },
		camera: "rtsp",
		lights: ["chamber_light", "chamber_light2", "heatbed_light", "work_light"],
		buildVolume: [350, 320, 325],
		printUrlScheme: "usb",
	},
	H2D_PRO: {
		id: "H2D_PRO",
		name: "H2D Pro",
		series: "H",
		codes: ["O1E"],
		serialPrefixes: ["239"],
		nozzles: 2,
		rackSlots: 0,
		enclosed: true,
		chamberSensor: true,
		doorSensor: true,
		airDuct: true,
		fans: ["partCooling", "auxiliary", "chamber"],
		maxTemperatures: { nozzle: 350, bed: 120, chamber: 65 },
		camera: "rtsp",
		lights: ["chamber_light", "chamber_light2", "heatbed_light", "work_light"],
		buildVolume: [350, 320, 325],
		printUrlScheme: "usb",
	},
	H2S: {
		id: "H2S",
		name: "H2S",
		series: "H",
		codes: ["O1S"],
		serialPrefixes: ["093"],
		nozzles: 1,
		rackSlots: 0,
		enclosed: true,
		chamberSensor: true,
		doorSensor: true,
		airDuct: true,
		fans: ["partCooling", "auxiliary", "chamber"],
		maxTemperatures: { nozzle: 350, bed: 120, chamber: 65 },
		camera: "rtsp",
		lights: ["chamber_light", "chamber_light2", "heatbed_light", "work_light"],
		buildVolume: [340, 320, 340],
		printUrlScheme: "usb",
	},
	H2C: {
		id: "H2C",
		name: "H2C",
		series: "H",
		codes: ["O1C2", "O1C"],
		serialPrefixes: ["31B"],
		nozzles: 2,
		rackSlots: 6,
		enclosed: true,
		chamberSensor: true,
		doorSensor: true,
		airDuct: true,
		fans: ["partCooling", "auxiliary", "chamber"],
		maxTemperatures: { nozzle: 350, bed: 120, chamber: 65 },
		camera: "rtsp",
		lights: ["chamber_light", "chamber_light2", "heatbed_light", "work_light"],
		buildVolume: [330, 320, 325],
		printUrlScheme: "ftp",
	},
	H3C: {
		id: "H3C",
		name: "H3C",
		series: "H",
		codes: ["N10"],
		serialPrefixes: ["32X"],
		nozzles: 1,
		rackSlots: 9,
		enclosed: true,
		chamberSensor: true,
		doorSensor: true,
		airDuct: true,
		fans: ["partCooling", "auxiliary", "secondaryAuxiliary", "chamber"],
		maxTemperatures: { nozzle: 350, bed: 120, chamber: 65 },
		camera: "rtsp",
		lights: ["chamber_light", "heatbed_light"],
		buildVolume: [330, 320, 325],
		printUrlScheme: "ftp",
		maxTlsVersion: "TLSv1.2",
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

/** Strips what printers add around a name: `"Bambu Lab X1-Carbon"`, `"N7-V2"`. */
function simplify(name: string): string {
	return name
		.toLowerCase()
		.replace(/^bambu\s*lab\s+/, "")
		.replace(/-v\d+$/, "")
		.replace(/[\s_-]+/g, " ");
}

/**
 * Looks up a model by id, by the printer's own model code (`"C12"`,
 * `"BL-P001"`, ...), or by marketing name (`"A1 mini"`,
 * `"Bambu Lab H2D Pro"`, case-insensitive). Returns `undefined` if nothing
 * matches.
 */
export function findModel(query: string): ModelInfo | undefined {
	const needle = query.trim();
	if (isPrinterModel(needle)) return MODELS[needle];
	const wanted = simplify(needle);
	return Object.values<ModelInfo>(MODELS).find((model) =>
		[model.id, model.name, ...model.codes].some(
			(name) => simplify(name) === wanted,
		),
	);
}

/**
 * Tells the model from a serial number's prefix. Returns `undefined` if the
 * prefix isn't known; pass `model` explicitly in that case.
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
