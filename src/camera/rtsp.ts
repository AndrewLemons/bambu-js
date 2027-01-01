import { spawn } from "node:child_process";
import { CameraError, TimeoutError } from "../errors";
import type { CameraFrame, StreamContext } from "./types";

const SOI = Buffer.from([0xff, 0xd8]);
const EOI = Buffer.from([0xff, 0xd9]);

/**
 * Splits ffmpeg's `image2pipe` MJPEG output into individual JPEGs. Inside
 * JPEG entropy-coded data every 0xFF byte is followed by 0x00, so the first
 * FF D9 after a start marker is the real end of the image.
 */
export class MjpegSplitter {
	#buffer: Buffer = Buffer.alloc(0);

	constructor(private readonly maxFrameSize: number) {}

	push(chunk: Buffer): Buffer[] {
		this.#buffer =
			this.#buffer.length === 0 ? chunk : Buffer.concat([this.#buffer, chunk]);
		const frames: Buffer[] = [];
		for (;;) {
			const start = this.#buffer.indexOf(SOI);
			if (start === -1) {
				this.#buffer = Buffer.alloc(0);
				break;
			}
			const end = this.#buffer.indexOf(EOI, start + 2);
			if (end === -1) {
				if (this.#buffer.length - start > this.maxFrameSize) {
					throw new CameraError(
						`A camera frame exceeded ${this.maxFrameSize} bytes.`,
					);
				}
				this.#buffer = this.#buffer.subarray(start);
				break;
			}
			frames.push(Buffer.from(this.#buffer.subarray(start, end + 2)));
			this.#buffer = this.#buffer.subarray(end + 2);
		}
		return frames;
	}
}

/** Builds the LAN RTSPS URL for a printer. */
export function rtspUrl(host: string, accessCode: string, port = 322): string {
	return `rtsps://bblp:${encodeURIComponent(accessCode)}@${host}:${port}/streaming/live/1`;
}

function describeFailure(stderr: string, host: string): CameraError {
	const text = stderr.toLowerCase();
	const tail = stderr.trim().split("\n").slice(-3).join(" ").slice(0, 300);
	if (text.includes("401") || text.includes("unauthorized")) {
		return new CameraError(`The camera at ${host} rejected the access code.`, {
			code: "AUTHENTICATION_FAILED",
		});
	}
	if (text.includes("connection refused")) {
		return new CameraError(
			`The camera at ${host} refused the connection. Turn on "LAN Mode Liveview" in the printer's settings.`,
			{ code: "LIVEVIEW_DISABLED" },
		);
	}
	return new CameraError(
		`ffmpeg couldn't read the camera at ${host}${tail ? `: ${tail}` : "."}`,
	);
}

/**
 * Streams frames from the RTSPS camera on port 322 (X1, H2, P2S, X2D) by
 * running ffmpeg and splitting its MJPEG output.
 */
export async function* rtspStream(
	context: StreamContext,
): AsyncGenerator<CameraFrame> {
	const { host, accessCode, port, timeout, maxFrameSize, signal, fps } =
		context;
	signal?.throwIfAborted();

	const args = [
		"-hide_banner",
		"-loglevel",
		"error",
		"-rtsp_transport",
		"tcp",
		"-i",
		rtspUrl(host, accessCode, port),
		...(fps ? ["-r", String(fps)] : []),
		"-f",
		"image2pipe",
		"-c:v",
		"mjpeg",
		"-q:v",
		"3",
		"pipe:1",
	];

	const ffmpeg = spawn(context.ffmpegPath, args, {
		stdio: ["ignore", "pipe", "pipe"],
		signal,
	});

	let stderr = "";
	ffmpeg.stderr.setEncoding("utf8");
	ffmpeg.stderr.on("data", (chunk: string) => {
		stderr = (stderr + chunk).slice(-4000);
	});

	let spawnError: unknown;
	const exited = new Promise<number | null>((resolve) => {
		ffmpeg.once("error", (error) => {
			spawnError = error;
			resolve(null);
		});
		ffmpeg.once("close", (code) => resolve(code));
	});

	// ffmpeg's timeout flags changed meaning between versions, so enforce the
	// limit here: kill ffmpeg if no frame arrives in time.
	let timer: NodeJS.Timeout | undefined;
	let timedOut = false;
	const resetTimer = () => {
		clearTimeout(timer);
		timer = setTimeout(() => {
			timedOut = true;
			ffmpeg.kill("SIGKILL");
		}, timeout);
	};
	resetTimer();

	const splitter = new MjpegSplitter(maxFrameSize);
	try {
		for await (const chunk of ffmpeg.stdout) {
			for (const data of splitter.push(chunk as Buffer)) {
				// Don't count the consumer's time with a frame against the camera.
				clearTimeout(timer);
				yield { data, timestamp: new Date() };
				resetTimer();
			}
		}
		await exited;
	} finally {
		clearTimeout(timer);
		if (ffmpeg.exitCode === null) ffmpeg.kill("SIGKILL");
	}

	if (signal?.aborted) throw signal.reason;
	if ((spawnError as NodeJS.ErrnoException | undefined)?.code === "ENOENT") {
		throw new CameraError(
			`ffmpeg wasn't found at "${context.ffmpegPath}". Install ffmpeg or pass \`ffmpegPath\`; it's needed for ${context.model.name} cameras.`,
			{ code: "FFMPEG_NOT_FOUND", cause: spawnError },
		);
	}
	if (timedOut) {
		throw new TimeoutError(`The camera at ${host} stopped sending frames.`);
	}
	throw describeFailure(stderr, host);
}
