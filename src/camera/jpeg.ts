import { connect } from "node:tls";
import { CameraError, ConnectionError, TimeoutError } from "../errors";
import type { CameraFrame, StreamContext } from "./types";

const HEADER_SIZE = 16;

/** Builds the 80-byte login packet the port-6000 camera server expects. */
export function authPacket(accessCode: string): Buffer {
	const packet = Buffer.alloc(80);
	packet.writeUInt32LE(0x40, 0); // payload size
	packet.writeUInt32LE(0x3000, 4); // packet type
	packet.writeUInt32LE(0, 8); // flags
	packet.writeUInt32LE(0, 12); // reserved
	packet.write("bblp", 16, 32, "ascii");
	packet.write(accessCode, 48, 32, "ascii");
	return packet;
}

/** Returns `true` if the buffer starts and ends with JPEG SOI/EOI markers. */
export function isJpeg(data: Uint8Array): boolean {
	return (
		data.length >= 4 &&
		data[0] === 0xff &&
		data[1] === 0xd8 &&
		data[data.length - 2] === 0xff &&
		data[data.length - 1] === 0xd9
	);
}

/**
 * Splits the port-6000 stream into frames. Each frame is a 16-byte header
 * (payload size as a little-endian uint32, then 12 bytes we ignore) followed
 * by a complete JPEG.
 */
export class JpegFrameParser {
	#buffer: Buffer = Buffer.alloc(0);

	constructor(private readonly maxFrameSize: number) {}

	push(chunk: Buffer): Buffer[] {
		this.#buffer =
			this.#buffer.length === 0 ? chunk : Buffer.concat([this.#buffer, chunk]);
		const frames: Buffer[] = [];
		while (this.#buffer.length >= HEADER_SIZE) {
			const size = this.#buffer.readUInt32LE(0);
			if (size === 0 || size > this.maxFrameSize) {
				throw new CameraError(
					`The camera sent a frame header with an invalid size (${size} bytes).`,
				);
			}
			const end = HEADER_SIZE + size;
			if (this.#buffer.length < end) break;
			const frame = Buffer.from(this.#buffer.subarray(HEADER_SIZE, end));
			this.#buffer = this.#buffer.subarray(end);
			if (!isJpeg(frame)) {
				throw new CameraError("The camera sent data that isn't a JPEG.");
			}
			frames.push(frame);
		}
		return frames;
	}
}

/** Streams frames from the TLS JPEG server on port 6000 (A1, P1, A2L). */
export async function* jpegStream(
	context: StreamContext,
): AsyncGenerator<CameraFrame> {
	const { host, accessCode, port, timeout, maxFrameSize, signal, model } =
		context;
	signal?.throwIfAborted();

	const socket = connect({
		host,
		port: port ?? 6000,
		rejectUnauthorized: false,
		...(model.maxTlsVersion ? { maxVersion: model.maxTlsVersion } : {}),
	});
	socket.on("timeout", () => {
		socket.destroy(
			new TimeoutError(`The camera at ${host} stopped sending frames.`),
		);
	});
	socket.setTimeout(timeout);
	socket.once("secureConnect", () => socket.write(authPacket(accessCode)));
	const onAbort = () => socket.destroy(signal?.reason);
	signal?.addEventListener("abort", onAbort, { once: true });

	const parser = new JpegFrameParser(maxFrameSize);
	let received = 0;
	try {
		for await (const chunk of socket) {
			for (const data of parser.push(chunk as Buffer)) {
				received++;
				// The socket is idle while the consumer works on a frame; that
				// isn't the camera's fault, so pause the timeout meanwhile.
				socket.setTimeout(0);
				yield { data, timestamp: new Date() };
				socket.setTimeout(timeout);
			}
		}
	} catch (error) {
		if (error instanceof CameraError || error instanceof TimeoutError) {
			throw error;
		}
		if (signal?.aborted) throw signal.reason;
		throw new ConnectionError(
			`Couldn't read the camera at ${host}: ${error instanceof Error ? error.message : String(error)}`,
			{ cause: error },
		);
	} finally {
		signal?.removeEventListener("abort", onAbort);
		socket.destroy();
	}

	throw new CameraError(
		received === 0
			? `The camera at ${host} closed the connection without sending a frame. Check the access code.`
			: `The camera at ${host} closed the connection.`,
		received === 0 ? { code: "AUTHENTICATION_FAILED" } : undefined,
	);
}
