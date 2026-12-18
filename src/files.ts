import { randomBytes } from "node:crypto";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { dirname, posix } from "node:path";
import { PassThrough, Readable } from "node:stream";
import { Client, FileType } from "basic-ftp";
import { BambuError, ConnectionError, FileTransferError } from "./errors";
import type { ModelInfo } from "./models";

/** Options for {@link FileClient}. */
export interface FileClientOptions {
	host: string;
	accessCode: string;
	/** Needed only for models with TLS quirks (the P2S). */
	model?: ModelInfo;
	/** FTPS port. Defaults to 990. */
	port?: number;
	/** Socket timeout in milliseconds. Defaults to 15 000. */
	timeout?: number;
	/**
	 * Close the connection after this many milliseconds without activity, so
	 * it doesn't take up one of the printer's few connection slots. The next
	 * call reconnects. Defaults to 30 000; set 0 to keep it open.
	 */
	idleTimeout?: number;
}

/** An entry in a directory listing. */
export interface FileEntry {
	name: string;
	/** Absolute path on the printer. */
	path: string;
	type: "file" | "directory";
	/** Size in bytes. */
	size: number;
	modifiedAt: Date | undefined;
}

/** Progress of an upload or download. */
export interface TransferProgress {
	/** Bytes transferred so far. */
	bytes: number;
	/** Total bytes, when known. */
	total: number | undefined;
}

export interface TransferOptions {
	onProgress?: (progress: TransferProgress) => void;
}

/** Anything {@link FileClient.upload} accepts as a source. */
export type UploadSource = string | Uint8Array | Readable;

function toFileError(error: unknown, action: string, path: string): BambuError {
	if (error instanceof BambuError) return error;
	const code = (error as { code?: unknown })?.code;
	const message = error instanceof Error ? error.message : String(error);
	if (code === 550 || /no such file|not found|ENOENT/i.test(message)) {
		return new FileTransferError(`Couldn't ${action} "${path}": not found.`, {
			cause: error,
			code: "FILE_NOT_FOUND",
		});
	}
	if (code === 452 || code === 552) {
		return new FileTransferError(
			`Couldn't ${action} "${path}": the printer's storage is full.`,
			{ cause: error },
		);
	}
	if (code === 530) {
		return new ConnectionError("The printer rejected the access code.", {
			cause: error,
			code: "AUTHENTICATION_FAILED",
		});
	}
	return new FileTransferError(`Couldn't ${action} "${path}": ${message}`, {
		cause: error,
	});
}

function absolute(path: string): string {
	return posix.normalize(`/${path}`);
}

/**
 * Reads and writes files on the printer's SD card or USB drive over FTPS.
 *
 * You usually get one from {@link BambuPrinter.files}. It connects on first
 * use, runs one operation at a time, and disconnects after a short idle
 * period.
 *
 * @example
 * ```ts
 * await printer.files.upload("./benchy.3mf", "/benchy.3mf");
 * for (const entry of await printer.files.list("/")) {
 *   console.log(entry.type, entry.path, entry.size);
 * }
 * ```
 */
export class FileClient {
	readonly #options: Required<Omit<FileClientOptions, "model">> & {
		model: ModelInfo | undefined;
	};
	#client: Client | undefined;
	#queue: Promise<unknown> = Promise.resolve();
	#idleTimer: NodeJS.Timeout | undefined;

	constructor(options: FileClientOptions) {
		if (!options.host) {
			throw new BambuError("INVALID_ARGUMENT", "`host` is required.");
		}
		if (!options.accessCode) {
			throw new BambuError("INVALID_ARGUMENT", "`accessCode` is required.");
		}
		this.#options = {
			port: 990,
			timeout: 15_000,
			idleTimeout: 30_000,
			...options,
			model: options.model,
		};
	}

	/** @internal Lets {@link BambuPrinter.setAccessCode} update credentials. */
	_setAccessCode(accessCode: string): void {
		this.#options.accessCode = accessCode;
		// Reconnect with the new code after whatever is running finishes.
		this.#queue = this.#queue.then(() => {
			this.#client?.close();
			this.#client = undefined;
		});
	}

	/** Lists a directory. Defaults to the storage root. */
	list(directory = "/"): Promise<FileEntry[]> {
		const dir = absolute(directory);
		return this.#run("list", dir, async (client) => {
			const entries = await client.list(dir);
			return entries
				.filter((entry) => entry.name !== "." && entry.name !== "..")
				.map((entry) => {
					// Some firmware returns full paths instead of names.
					const name = posix.basename(entry.name);
					return {
						name,
						path: posix.join(dir, name),
						type:
							entry.type === FileType.Directory
								? ("directory" as const)
								: ("file" as const),
						size: entry.size,
						modifiedAt: entry.modifiedAt,
					};
				});
		});
	}

	/**
	 * Uploads a file. Missing parent directories are created.
	 *
	 * @param source - A local file path, a `Buffer`/`Uint8Array`, or a readable stream.
	 * @param remotePath - Where to put it on the printer, e.g. `"/benchy.3mf"`.
	 */
	upload(
		source: UploadSource,
		remotePath: string,
		options: TransferOptions = {},
	): Promise<void> {
		const target = absolute(remotePath);
		return this.#run("upload", target, async (client) => {
			let total: number | undefined;
			let input: Readable | string;
			if (typeof source === "string") {
				total = (await stat(source)).size;
				input = source;
			} else if (source instanceof Uint8Array) {
				total = source.byteLength;
				input = Readable.from([source]);
			} else {
				input = source;
			}

			await client.ensureDir(posix.dirname(target));
			await client.cd("/");
			this.#track(client, total, options.onProgress);
			try {
				await client.uploadFrom(input, target);
			} finally {
				client.trackProgress();
			}
		});
	}

	/** Downloads a file into memory. */
	download(remotePath: string, options: TransferOptions = {}): Promise<Buffer> {
		const target = absolute(remotePath);
		return this.#run("download", target, async (client) => {
			const total = await client.size(target).catch(() => undefined);
			const chunks: Buffer[] = [];
			const sink = new PassThrough();
			sink.on("data", (chunk: Buffer) => chunks.push(chunk));
			this.#track(client, total, options.onProgress);
			try {
				await client.downloadTo(sink, target);
			} finally {
				client.trackProgress();
			}
			return Buffer.concat(chunks);
		});
	}

	/** Downloads a file to a local path, creating parent directories. */
	downloadTo(
		remotePath: string,
		localPath: string,
		options: TransferOptions = {},
	): Promise<void> {
		const target = absolute(remotePath);
		return this.#run("download", target, async (client) => {
			const total = await client.size(target).catch(() => undefined);
			await mkdir(dirname(localPath), { recursive: true });
			// Download next to the destination and rename at the end, so a failed
			// transfer never leaves a truncated file behind.
			const partial = `${localPath}.${randomBytes(4).toString("hex")}.partial`;
			this.#track(client, total, options.onProgress);
			try {
				await client.downloadTo(partial, target);
				await rename(partial, localPath);
			} catch (error) {
				await rm(partial, { force: true }).catch(() => {});
				throw error;
			} finally {
				client.trackProgress();
			}
		});
	}

	/** Deletes a file. */
	delete(remotePath: string): Promise<void> {
		const target = absolute(remotePath);
		return this.#run("delete", target, (client) =>
			client.remove(target).then(() => undefined),
		);
	}

	/** Deletes a directory and everything in it. */
	deleteDirectory(remotePath: string): Promise<void> {
		const target = absolute(remotePath);
		return this.#run("delete", target, async (client) => {
			await client.removeDir(target);
			await client.cd("/");
		});
	}

	/** Creates a directory and any missing parents. */
	mkdir(remotePath: string): Promise<void> {
		const target = absolute(remotePath);
		return this.#run("create", target, async (client) => {
			await client.ensureDir(target);
			await client.cd("/");
		});
	}

	/** Renames or moves a file. */
	rename(from: string, to: string): Promise<void> {
		const source = absolute(from);
		return this.#run("rename", source, (client) =>
			client.rename(source, absolute(to)).then(() => undefined),
		);
	}

	/** Returns `true` if a file or directory exists. */
	async exists(remotePath: string): Promise<boolean> {
		const target = absolute(remotePath);
		if (target === "/") return true;
		const entries = await this.list(posix.dirname(target)).catch(
			(error: unknown) => {
				if (error instanceof BambuError && error.code === "FILE_NOT_FOUND") {
					return [];
				}
				throw error;
			},
		);
		return entries.some((entry) => entry.path === target);
	}

	/**
	 * Closes the connection once queued operations finish. Later calls
	 * reconnect automatically.
	 */
	async close(): Promise<void> {
		clearTimeout(this.#idleTimer);
		await this.#queue.catch(() => {});
		this.#client?.close();
		this.#client = undefined;
	}

	async [Symbol.asyncDispose](): Promise<void> {
		await this.close();
	}

	#track(
		client: Client,
		total: number | undefined,
		onProgress: TransferOptions["onProgress"],
	): void {
		if (!onProgress) return;
		client.trackProgress((info) => onProgress({ bytes: info.bytes, total }));
	}

	async #connect(): Promise<Client> {
		if (this.#client && !this.#client.closed) return this.#client;
		const { host, port, accessCode, timeout, model } = this.#options;
		const client = new Client(timeout);
		try {
			await client.access({
				host,
				port,
				user: "bblp",
				password: accessCode,
				secure: "implicit",
				secureOptions: {
					rejectUnauthorized: false,
					...(model?.maxTlsVersion ? { maxVersion: model.maxTlsVersion } : {}),
				},
			});
		} catch (error) {
			client.close();
			if ((error as { code?: unknown })?.code === 530) {
				throw new ConnectionError("The printer rejected the access code.", {
					cause: error,
					code: "AUTHENTICATION_FAILED",
				});
			}
			throw new ConnectionError(
				`Couldn't open an FTPS connection to ${host}:${port}: ${error instanceof Error ? error.message : String(error)}`,
				{ cause: error },
			);
		}
		this.#client = client;
		return client;
	}

	#run<T>(
		action: string,
		path: string,
		operation: (client: Client) => Promise<T>,
	): Promise<T> {
		const task = this.#queue.then(async () => {
			clearTimeout(this.#idleTimer);
			try {
				const client = await this.#connect();
				return await operation(client);
			} catch (error) {
				// A failed transfer can leave the control connection unusable.
				if (this.#client?.closed) this.#client = undefined;
				throw toFileError(error, action, path);
			} finally {
				this.#scheduleIdleClose();
			}
		});
		this.#queue = task.catch(() => {});
		return task;
	}

	#scheduleIdleClose(): void {
		const { idleTimeout } = this.#options;
		if (idleTimeout <= 0) return;
		clearTimeout(this.#idleTimer);
		this.#idleTimer = setTimeout(() => {
			this.#client?.close();
			this.#client = undefined;
		}, idleTimeout);
		this.#idleTimer.unref();
	}
}
