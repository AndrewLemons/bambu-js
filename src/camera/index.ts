import { BambuError, CameraError } from "../errors";
import { findModel, type ModelInfo, type PrinterModel } from "../models";
import { jpegStream } from "./jpeg";
import { rtspStream } from "./rtsp";
import type { CameraFrame, StreamContext } from "./types";

export type { CameraFrame } from "./types";

/** Options for {@link CameraClient}. */
export interface CameraClientOptions {
	host: string;
	accessCode: string;
	/** Picks the camera protocol. */
	model: PrinterModel | ModelInfo;
	/** Overrides the camera port (6000 for JPEG, 322 for RTSP). */
	port?: number;
	/** Milliseconds to wait for a frame before giving up. Defaults to 10 000. */
	timeout?: number;
	/** Largest frame to accept, in bytes. Defaults to 4 MiB. */
	maxFrameSize?: number;
	/** Path to the ffmpeg binary, for RTSP cameras. Defaults to `"ffmpeg"`. */
	ffmpegPath?: string;
	/** @internal Lets the printer report a known-disabled liveview before trying. */
	liveviewEnabled?: () => boolean | null;
}

export interface FrameOptions {
	/** Cancels the stream. */
	signal?: AbortSignal;
	/**
	 * Frame rate to ask ffmpeg for, on RTSP cameras. Lower rates use less CPU.
	 * The JPEG cameras send at their own fixed rate.
	 */
	fps?: number;
}

export interface SnapshotOptions {
	signal?: AbortSignal;
	/**
	 * Frames to discard before returning one. The JPEG camera can replay a
	 * buffered frame right after connecting; skip one or two if you need an
	 * image that's guaranteed fresh. Defaults to 0.
	 */
	skip?: number;
}

/**
 * Captures images from the printer's camera.
 *
 * A1, A1 mini, A2L, P1P, and P1S printers serve JPEGs over TLS on port 6000.
 * Other models stream RTSPS on port 322, which needs `ffmpeg` on the PATH and
 * "LAN Mode Liveview" switched on at the printer.
 *
 * @example
 * ```ts
 * const frame = await printer.camera.snapshot();
 * await writeFile("snapshot.jpg", frame.data);
 *
 * for await (const frame of printer.camera.frames()) {
 *   broadcast(frame.data);
 *   if (done) break; // closes the stream
 * }
 * ```
 */
export class CameraClient {
	readonly #options: CameraClientOptions & {
		timeout: number;
		maxFrameSize: number;
		ffmpegPath: string;
	};
	readonly #model: ModelInfo;

	constructor(options: CameraClientOptions) {
		if (!options.host) {
			throw new BambuError("INVALID_ARGUMENT", "`host` is required.");
		}
		if (!options.accessCode) {
			throw new BambuError("INVALID_ARGUMENT", "`accessCode` is required.");
		}
		const model =
			typeof options.model === "string"
				? findModel(options.model)
				: options.model;
		if (!model) {
			throw new BambuError(
				"UNKNOWN_MODEL",
				`Unknown printer model "${String(options.model)}".`,
			);
		}
		this.#model = model;
		this.#options = {
			timeout: 10_000,
			maxFrameSize: 4 * 1024 * 1024,
			ffmpegPath: "ffmpeg",
			...options,
		};
	}

	/** `"jpeg"` or `"rtsp"`, depending on the model. */
	get transport(): ModelInfo["camera"] {
		return this.#model.camera;
	}

	/** @internal Lets {@link BambuPrinter.setAccessCode} update credentials. */
	_setAccessCode(accessCode: string): void {
		this.#options.accessCode = accessCode;
	}

	/**
	 * Streams frames until you stop iterating, the signal aborts, or the
	 * connection fails. Breaking out of a `for await` loop closes the stream.
	 */
	frames(options: FrameOptions = {}): AsyncGenerator<CameraFrame> {
		if (
			this.#model.camera === "rtsp" &&
			this.#options.liveviewEnabled?.() === false
		) {
			const error = new CameraError(
				`LAN Mode Liveview is off on this printer. Turn it on in the printer's settings to use the ${this.#model.name} camera.`,
				{ code: "LIVEVIEW_DISABLED" },
			);
			return (async function* () {
				yield* [];
				throw error;
			})();
		}
		const context: StreamContext = {
			host: this.#options.host,
			accessCode: this.#options.accessCode,
			model: this.#model,
			port: this.#options.port,
			timeout: this.#options.timeout,
			maxFrameSize: this.#options.maxFrameSize,
			ffmpegPath: this.#options.ffmpegPath,
			fps: options.fps,
			signal: options.signal,
		};
		return this.#model.camera === "jpeg"
			? jpegStream(context)
			: rtspStream(context);
	}

	/** Captures a single frame. */
	async snapshot(options: SnapshotOptions = {}): Promise<CameraFrame> {
		let skipped = 0;
		const skip = options.skip ?? 0;
		for await (const frame of this.frames({
			signal: options.signal,
			fps: this.#model.camera === "rtsp" ? 5 : undefined,
		})) {
			if (skipped++ >= skip) return frame;
		}
		// frames() always throws rather than ending quietly.
		throw new CameraError("The camera stream ended without a frame.");
	}
}
