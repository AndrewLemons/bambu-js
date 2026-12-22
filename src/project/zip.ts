import { inflateRawSync } from "node:zlib";
import { BambuError } from "../errors";

const LOCAL_HEADER = 0x04034b50;
const CENTRAL_HEADER = 0x02014b50;
const END = 0x06054b50;
const END64 = 0x06064b50;
const END64_LOCATOR = 0x07064b50;
const END_SIZE = 22;
const END64_LOCATOR_SIZE = 20;
const MAX_COMMENT = 0xffff;
const STORED = 0;
const DEFLATED = 8;
/** Stands in for a 32-bit value that's in the ZIP64 fields instead. */
const IN_ZIP64 = 0xffffffff;
/**
 * No metadata file comes near this. It keeps a broken or malicious archive
 * from using up all memory.
 */
const MAX_ENTRY_SIZE = 64 * 1024 * 1024;

interface Entry {
	method: number;
	compressedSize: number;
	offset: number;
}

function broken(message: string, cause?: unknown): BambuError {
	return new BambuError(
		"INVALID_ARGUMENT",
		`Not a valid 3MF file: ${message}`,
		{
			cause,
		},
	);
}

function readUInt64(data: Buffer, offset: number): number {
	return Number(data.readBigUInt64LE(offset));
}

function findEnd(data: Buffer): number {
	const first = Math.max(0, data.length - END_SIZE - MAX_COMMENT);
	for (let i = data.length - END_SIZE; i >= first; i--) {
		if (data.readUInt32LE(i) === END) return i;
	}
	throw broken("it isn't a ZIP archive.");
}

/** Finds where the list of files starts and how many there are. */
function readEnd(data: Buffer): { count: number; offset: number } {
	const end = findEnd(data);
	const locator = end - END64_LOCATOR_SIZE;
	if (locator >= 0 && data.readUInt32LE(locator) === END64_LOCATOR) {
		const end64 = readUInt64(data, locator + 8);
		if (data.readUInt32LE(end64) !== END64) throw broken("bad ZIP64 record.");
		return {
			count: readUInt64(data, end64 + 32),
			offset: readUInt64(data, end64 + 48),
		};
	}
	return {
		count: data.readUInt16LE(end + 10),
		offset: data.readUInt32LE(end + 16),
	};
}

/** Reads the ZIP64 values of a file, in the fixed order the format uses. */
function zip64Fields(extra: Buffer): number[] {
	for (let i = 0; i + 4 <= extra.length; ) {
		const size = extra.readUInt16LE(i + 2);
		if (extra.readUInt16LE(i) === 1) {
			const values: number[] = [];
			for (let j = i + 4; j + 8 <= i + 4 + size; j += 8) {
				values.push(readUInt64(extra, j));
			}
			return values;
		}
		i += 4 + size;
	}
	return [];
}

/**
 * Reads single files out of a ZIP archive in memory. Covers what slicers
 * write: stored and deflated files, with or without ZIP64.
 */
export class ZipReader {
	readonly #data: Buffer;
	readonly #entries = new Map<string, Entry>();

	constructor(data: Buffer) {
		this.#data = data;
		try {
			this.#readEntries();
		} catch (error) {
			if (error instanceof BambuError) throw error;
			throw broken("the ZIP archive is damaged.", error);
		}
	}

	#readEntries(): void {
		const data = this.#data;
		const { count, offset } = readEnd(data);
		let at = offset;
		for (let i = 0; i < count; i++) {
			if (data.readUInt32LE(at) !== CENTRAL_HEADER) {
				throw broken("the ZIP archive is damaged.");
			}
			const nameLength = data.readUInt16LE(at + 28);
			const extraLength = data.readUInt16LE(at + 30);
			const nameEnd = at + 46 + nameLength;
			const extra = zip64Fields(data.subarray(nameEnd, nameEnd + extraLength));
			const size = data.readUInt32LE(at + 24);
			const compressedSize = data.readUInt32LE(at + 20);
			const localOffset = data.readUInt32LE(at + 42);
			// Only the values that didn't fit are in the extra field.
			if (size === IN_ZIP64) extra.shift();
			this.#entries.set(data.toString("utf8", at + 46, nameEnd), {
				method: data.readUInt16LE(at + 10),
				compressedSize:
					compressedSize === IN_ZIP64 ? (extra.shift() ?? 0) : compressedSize,
				offset: localOffset === IN_ZIP64 ? (extra.shift() ?? 0) : localOffset,
			});
			at = nameEnd + extraLength + data.readUInt16LE(at + 32);
		}
	}

	/** Returns a file's contents, or `undefined` if it isn't in the archive. */
	read(name: string): Buffer | undefined {
		const entry = this.#entries.get(name);
		if (!entry) return undefined;
		const data = this.#data;
		try {
			const { offset, method, compressedSize } = entry;
			if (data.readUInt32LE(offset) !== LOCAL_HEADER) {
				throw broken(`"${name}" is damaged.`);
			}
			const start =
				offset +
				30 +
				data.readUInt16LE(offset + 26) +
				data.readUInt16LE(offset + 28);
			const content = data.subarray(start, start + compressedSize);
			if (method === STORED) return Buffer.from(content);
			if (method === DEFLATED) {
				return inflateRawSync(content, { maxOutputLength: MAX_ENTRY_SIZE });
			}
		} catch (error) {
			if (error instanceof BambuError) throw error;
			throw broken(`"${name}" is damaged.`, error);
		}
		throw broken(`"${name}" uses an unsupported compression method.`);
	}
}
