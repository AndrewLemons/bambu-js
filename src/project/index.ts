import { readFile } from "node:fs/promises";
import type { BedType } from "../commands";
import { BambuError } from "../errors";
import { filamentName } from "../filaments";
import { findModel, type ModelInfo } from "../models";
import { color, num, str } from "../state/values";
import { ZipReader } from "./zip";

/** A filament a plate uses. */
export interface ProjectFilament {
	/**
	 * The slicer's number for it, starting at 1. Its tray goes at
	 * `amsMapping[id - 1]`, and `status.job.trays[id - 1]` is where it's
	 * being fed from.
	 */
	id: number;
	/** Material, e.g. `"PLA"`. */
	material: string | null;
	/** Color as `#RRGGBBAA`. */
	color: string | null;
	/** Bambu filament preset id, e.g. `"GFA00"`. */
	filamentId: string | null;
	/** Product name behind {@link filamentId}, e.g. `"Bambu PLA Basic"`. */
	name: string | null;
	/** Filament the plate needs, in grams. */
	grams: number | null;
	/** Filament the plate needs, in metres. */
	meters: number | null;
}

/** An object on a plate. */
export interface ProjectObject {
	/** The id `skipObjects()` takes. */
	id: number;
	name: string;
}

/** One sliced plate of a 3MF project. */
export interface ProjectPlate {
	/** Plate number, starting at 1. */
	index: number;
	/** The slicer's estimate of the printing time, in seconds. */
	printSeconds: number | null;
	/** Weight of all filament used, in grams. */
	grams: number | null;
	filaments: ProjectFilament[];
	objects: ProjectObject[];
	/** The printer it was sliced for, if it's one this library knows. */
	printer: ModelInfo | null;
	/** Nozzle diameters it was sliced for, in millimetres. */
	nozzleDiameters: number[];
	bedType: Exclude<BedType, "auto"> | (string & {}) | null;
	usesSupport: boolean | null;
	/** PNG preview of the plate. */
	thumbnail: Buffer | null;
}

/** What's inside a sliced 3MF file. */
export interface Project {
	/** The sliced plates. Files usually have one. */
	plates: ProjectPlate[];
}

const ENTITIES: Record<string, string> = {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: '"',
	apos: "'",
};

function unescapeXml(text: string): string {
	return text.replace(
		/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi,
		(match, hex, decimal, name) => {
			if (name) return ENTITIES[name] ?? match;
			const code = hex ? Number.parseInt(hex, 16) : Number(decimal);
			return code <= 0x10ffff ? String.fromCodePoint(code) : match;
		},
	);
}

/** Returns the attributes of every `<name>` tag in `xml`. */
function tags(xml: string, name: string): Record<string, string>[] {
	const pattern = new RegExp(`<${name}\\s((?:[^>"]|"[^"]*")*)>`, "g");
	return [...xml.matchAll(pattern)].map((tag) =>
		Object.fromEntries(
			[...(tag[1] ?? "").matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)].map(
				([, key, value]) => [key, unescapeXml(value ?? "")],
			),
		),
	);
}

function bedType(zip: ZipReader, index: number): string | null {
	const json = zip.read(`Metadata/plate_${index}.json`);
	if (!json) return null;
	try {
		return str(JSON.parse(json.toString("utf8")).bed_type);
	} catch {
		return null;
	}
}

function parsePlate(xml: string, zip: ZipReader): ProjectPlate {
	const metadata = new Map(
		tags(xml, "metadata").map((tag) => [tag.key, tag.value]),
	);
	const index = num(metadata.get("index")) ?? 1;
	const support = metadata.get("support_used");
	return {
		index,
		printSeconds: num(metadata.get("prediction")),
		grams: num(metadata.get("weight")),
		filaments: tags(xml, "filament").map((tag) => ({
			id: num(tag.id) ?? 0,
			material: str(tag.type),
			color: color(tag.color?.replace(/^#/, "")),
			filamentId: str(tag.tray_info_idx),
			name: filamentName(tag.tray_info_idx ?? "") ?? null,
			grams: num(tag.used_g),
			meters: num(tag.used_m),
		})),
		objects: tags(xml, "object").flatMap((tag) => {
			const id = num(tag.identify_id);
			// Skipped here means it was left out when slicing.
			return id === null || tag.skipped === "true"
				? []
				: [{ id, name: tag.name ?? "" }];
		}),
		printer: findModel(metadata.get("printer_model_id") ?? "") ?? null,
		nozzleDiameters: (metadata.get("nozzle_diameters") ?? "")
			.split(",")
			.map(num)
			.filter((diameter) => diameter !== null),
		bedType: bedType(zip, index),
		usesSupport: support === undefined ? null : support === "true",
		thumbnail: zip.read(`Metadata/plate_${index}.png`) ?? null,
	};
}

/**
 * Reads a sliced 3MF file: how long each plate takes, the filament it needs,
 * the objects on it, and its preview image.
 *
 * @param source - Local file path, or the file's contents.
 *
 * @example
 * ```ts
 * const { plates } = await readProject("./benchy.gcode.3mf");
 * for (const filament of plates[0].filaments) {
 *   console.log(filament.material, filament.color, filament.grams);
 * }
 * ```
 *
 * @throws {BambuError} `INVALID_ARGUMENT` if it isn't a sliced 3MF file.
 */
export async function readProject(
	source: string | Uint8Array,
): Promise<Project> {
	const data =
		typeof source === "string"
			? await readFile(source)
			: Buffer.from(source.buffer, source.byteOffset, source.byteLength);
	const zip = new ZipReader(data);
	const xml = zip.read("Metadata/slice_info.config")?.toString("utf8") ?? "";
	const plates = [...xml.matchAll(/<plate>([\s\S]*?)<\/plate>/g)].map((match) =>
		parsePlate(match[1] ?? "", zip),
	);
	if (plates.length === 0) {
		throw new BambuError(
			"INVALID_ARGUMENT",
			"This 3MF file isn't sliced. In the slicer, use “Export plate sliced file”.",
		);
	}
	return { plates };
}
