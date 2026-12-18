import type { ModelInfo } from "../models";

/** One camera image. */
export interface CameraFrame {
	/** JPEG bytes. */
	data: Buffer;
	/** When the frame arrived. */
	timestamp: Date;
}

/** @internal */
export interface StreamContext {
	host: string;
	accessCode: string;
	model: ModelInfo;
	port: number | undefined;
	timeout: number;
	maxFrameSize: number;
	ffmpegPath: string;
	fps: number | undefined;
	signal: AbortSignal | undefined;
}
