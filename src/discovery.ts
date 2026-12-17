import { createSocket } from "node:dgram";
import { BambuError } from "./errors";
import { findModel, type PrinterModel } from "./models";

/** A printer found on the local network. */
export interface DiscoveredPrinter {
	/** IP address. */
	host: string;
	serial: string;
	/** The name set on the printer. */
	name: string | undefined;
	/** Matched model, or `undefined` if the model code isn't known. */
	model: PrinterModel | undefined;
	/** The printer's own model code, e.g. `"C12"`. */
	modelCode: string | undefined;
	/** Firmware version, e.g. `"01.07.00.00"`. */
	firmware: string | undefined;
	/** Wi-Fi signal in dBm. */
	signal: number | undefined;
	/** `"lan"` for LAN-only mode, `"cloud"` otherwise. */
	connection: string | undefined;
	/** All headers from the announcement, lower-cased. */
	headers: Record<string, string>;
}

export interface DiscoveryOptions {
	/** How long to listen, in milliseconds. Defaults to 10 000. */
	timeout?: number;
	/** Stops listening early. */
	signal?: AbortSignal;
	/** UDP port to listen on. Defaults to 2021. */
	port?: number;
	/** Called once for each printer, as soon as it's found. */
	onPrinter?: (printer: DiscoveredPrinter) => void;
}

/**
 * Parses one SSDP `NOTIFY` announcement. Returns `undefined` if it isn't from
 * a Bambu Lab printer.
 */
export function parseAnnouncement(
	message: string,
	sender?: string,
): DiscoveredPrinter | undefined {
	const lines = message.split(/\r?\n/);
	if (!/^NOTIFY\b/i.test(lines[0] ?? "")) return undefined;

	const headers: Record<string, string> = {};
	for (const line of lines.slice(1)) {
		const index = line.indexOf(":");
		if (index <= 0) continue;
		headers[line.slice(0, index).trim().toLowerCase()] = line
			.slice(index + 1)
			.trim();
	}

	const isBambu =
		headers.nt?.includes("bambulab") ||
		Object.keys(headers).some((key) => key.endsWith(".bambu.com"));
	const serial = headers.usn;
	const host = headers.location || sender;
	if (!isBambu || !serial || !host) return undefined;

	const modelCode = headers["devmodel.bambu.com"];
	const signal = Number.parseInt(headers["devsignal.bambu.com"] ?? "", 10);
	return {
		host,
		serial,
		name: headers["devname.bambu.com"],
		model: modelCode ? findModel(modelCode)?.id : undefined,
		modelCode,
		firmware: headers["devversion.bambu.com"],
		signal: Number.isFinite(signal) ? signal : undefined,
		connection: headers["devconnect.bambu.com"],
		headers,
	};
}

/**
 * Listens for printers announcing themselves on the local network.
 *
 * Printers broadcast an SSDP announcement every few seconds, so a 10-second
 * listen normally finds everything on the same subnet. Announcements don't
 * cross routers or most VPNs.
 *
 * @example
 * ```ts
 * const printers = await discoverPrinters({ timeout: 5000 });
 * for (const p of printers) console.log(p.name, p.model, p.host, p.serial);
 * ```
 */
export function discoverPrinters(
	options: DiscoveryOptions = {},
): Promise<DiscoveredPrinter[]> {
	const { timeout = 10_000, port = 2021, signal, onPrinter } = options;
	if (signal?.aborted) return Promise.resolve([]);

	return new Promise((resolve, reject) => {
		const found = new Map<string, DiscoveredPrinter>();
		const socket = createSocket({ type: "udp4", reuseAddr: true });

		const finish = () => {
			clearTimeout(timer);
			signal?.removeEventListener("abort", finish);
			socket.close();
			resolve([...found.values()]);
		};
		const timer = setTimeout(finish, timeout);
		signal?.addEventListener("abort", finish, { once: true });

		socket.on("message", (data, remote) => {
			const printer = parseAnnouncement(data.toString("utf8"), remote.address);
			if (!printer || found.has(printer.serial)) return;
			found.set(printer.serial, printer);
			try {
				onPrinter?.(printer);
			} catch (error) {
				// Surface the caller's bug without killing the listener.
				queueMicrotask(() => {
					throw error;
				});
			}
		});
		socket.once("error", (error) => {
			clearTimeout(timer);
			signal?.removeEventListener("abort", finish);
			socket.close();
			reject(
				new BambuError(
					"CONNECTION_FAILED",
					`Couldn't listen for printers on UDP port ${port}: ${error.message}`,
					{ cause: error },
				),
			);
		});
		socket.bind(port, () => {
			try {
				socket.addMembership("239.255.255.250");
			} catch {
				// Broadcast announcements still arrive without the multicast group.
			}
		});
	});
}
