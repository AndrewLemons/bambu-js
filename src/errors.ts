/**
 * Machine-readable error codes. Every error thrown by this library is a
 * {@link BambuError} with one of these codes, so you can branch on
 * `error.code` instead of parsing messages.
 */
export type BambuErrorCode =
	/** A required option was missing or had the wrong shape. */
	| "INVALID_ARGUMENT"
	/** This printer, or its firmware, doesn't have the feature. */
	| "NOT_SUPPORTED"
	/** The printer model couldn't be determined, or isn't supported. */
	| "UNKNOWN_MODEL"
	/** The printer couldn't be reached (DNS, refused, reset, TLS failure). */
	| "CONNECTION_FAILED"
	/** The printer rejected the access code. */
	| "AUTHENTICATION_FAILED"
	/** An operation didn't finish within its time limit. */
	| "TIMEOUT"
	/** A method that needs a live connection was called while disconnected. */
	| "NOT_CONNECTED"
	/** The printer answered a command with a failure result. */
	| "COMMAND_FAILED"
	/** An FTPS operation failed. */
	| "FILE_TRANSFER_FAILED"
	/** A file or directory doesn't exist on the printer. */
	| "FILE_NOT_FOUND"
	/** The camera returned bad data or the stream ended unexpectedly. */
	| "CAMERA_FAILED"
	/** The printer's LAN liveview setting is off, so RTSP isn't available. */
	| "LIVEVIEW_DISABLED"
	/** RTSP cameras need `ffmpeg`, and it wasn't found on the PATH. */
	| "FFMPEG_NOT_FOUND";

/**
 * Base class for every error this library throws.
 *
 * @example
 * ```ts
 * try {
 *   await printer.connect();
 * } catch (error) {
 *   if (error instanceof BambuError && error.code === "AUTHENTICATION_FAILED") {
 *     console.error("Wrong access code");
 *   }
 * }
 * ```
 */
export class BambuError extends Error {
	override name = "BambuError";

	constructor(
		readonly code: BambuErrorCode,
		message: string,
		options?: { cause?: unknown },
	) {
		super(message, options);
	}
}

/** Thrown when a printer can't be reached or the connection drops. */
export class ConnectionError extends BambuError {
	override name = "ConnectionError";

	constructor(
		message: string,
		options?: {
			cause?: unknown;
			code?: Extract<
				BambuErrorCode,
				"CONNECTION_FAILED" | "AUTHENTICATION_FAILED" | "NOT_CONNECTED"
			>;
		},
	) {
		super(options?.code ?? "CONNECTION_FAILED", message, options);
	}
}

/** Thrown when an operation runs past its time limit. */
export class TimeoutError extends BambuError {
	override name = "TimeoutError";

	constructor(message: string, options?: { cause?: unknown }) {
		super("TIMEOUT", message, options);
	}
}

/** Thrown when the printer answers a command with a failure. */
export class CommandError extends BambuError {
	override name = "CommandError";

	constructor(
		message: string,
		/** The printer's full reply, if there was one. */
		readonly response?: Record<string, unknown>,
	) {
		super("COMMAND_FAILED", message);
	}
}

/** Thrown when an FTPS operation fails. */
export class FileTransferError extends BambuError {
	override name = "FileTransferError";

	constructor(
		message: string,
		options?: {
			cause?: unknown;
			code?: Extract<BambuErrorCode, "FILE_TRANSFER_FAILED" | "FILE_NOT_FOUND">;
		},
	) {
		super(options?.code ?? "FILE_TRANSFER_FAILED", message, options);
	}
}

/** Thrown when the camera can't produce a frame. */
export class CameraError extends BambuError {
	override name = "CameraError";

	constructor(
		message: string,
		options?: {
			cause?: unknown;
			code?: Extract<
				BambuErrorCode,
				| "CAMERA_FAILED"
				| "LIVEVIEW_DISABLED"
				| "FFMPEG_NOT_FOUND"
				| "AUTHENTICATION_FAILED"
			>;
		},
	) {
		super(options?.code ?? "CAMERA_FAILED", message, options);
	}
}
