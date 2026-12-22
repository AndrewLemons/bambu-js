#!/usr/bin/env node
/**
 * A small command-line tool for checking a printer: find it, read its
 * status, watch reports, or grab a camera frame.
 */
import { writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import {
	BambuError,
	BambuPrinter,
	discoverPrinters,
	type PrinterModel,
	type PrinterStatus,
	type TrayStatus,
} from "bambu-js";

const HELP = `Usage: bambu-js <command> [options]

Commands:
  discover              List printers announcing themselves on the network
  status                Connect and print the printer's current status
  watch                 Print a line whenever the status changes (Ctrl-C to stop)
  snapshot [file]       Save a camera frame (default: snapshot.jpg)

Connection options (or set BAMBU_HOST, BAMBU_SERIAL, BAMBU_ACCESS_CODE, BAMBU_MODEL):
  --host <ip>           Printer IP address
  --serial <serial>     Serial number
  --access-code <code>  LAN access code
  --model <model>       Model, e.g. P1S or H2D (optional for most printers)
  --port <port>         MQTT port, if the printer is behind a proxy (default: 8883)

Other options:
  --json                Output JSON (status, discover) or raw reports as JSON lines (watch)
  --timeout <ms>        How long discover listens (default: 10000)
  -h, --help            Show this help
`;

function fail(message: string): never {
	process.stderr.write(`${message}\n`);
	process.exit(1);
}

function connectionOptions(
	values: Record<string, string | boolean | undefined>,
) {
	const pick = (flag: string, env: string) => {
		const value = values[flag];
		return typeof value === "string" ? value : process.env[env];
	};
	const host = pick("host", "BAMBU_HOST");
	const serial = pick("serial", "BAMBU_SERIAL");
	const accessCode = pick("access-code", "BAMBU_ACCESS_CODE");
	const model = pick("model", "BAMBU_MODEL");
	if (!host || !serial || !accessCode) {
		fail(
			"Missing connection details. Pass --host, --serial, and --access-code (or set BAMBU_HOST, BAMBU_SERIAL, and BAMBU_ACCESS_CODE).",
		);
	}
	return {
		host,
		serial,
		accessCode,
		model: model?.toUpperCase() as PrinterModel | undefined,
		port:
			typeof values.port === "string"
				? positiveInteger("--port", values.port)
				: undefined,
		reconnect: false,
	};
}

function positiveInteger(flag: string, value: string): number {
	const number = Number(value);
	if (!Number.isInteger(number) || number <= 0) {
		fail(`${flag} must be a positive whole number, not "${value}".`);
	}
	return number;
}

function temperature(t: { current: number | null; target: number | null }) {
	if (t.current === null) return "?";
	return t.target ? `${t.current}/${t.target}°C` : `${t.current}°C`;
}

function summary(status: PrinterStatus): string {
	const parts: (string | false | null)[] = [
		status.state,
		status.stage && status.state !== "idle" && status.stage.name,
		status.job.name &&
			status.state !== "idle" &&
			`${status.job.name} ${status.job.progress}%`,
		status.job.remainingMinutes !== null &&
			status.state === "printing" &&
			`${status.job.remainingMinutes} min left`,
		`nozzle ${status.nozzles.map((n) => temperature(n.temperature)).join(" / ")}`,
		`bed ${temperature(status.bed)}`,
		status.chamberTemperature !== null &&
			`chamber ${status.chamberTemperature}°C`,
	];
	return parts.filter(Boolean).join(" · ");
}

function describeTray(tray: TrayStatus): string {
	return `${tray.material ?? "unknown"} ${tray.colorName ?? tray.color ?? ""}`.trim();
}

function details(printer: BambuPrinter): string {
	const { status } = printer;
	const lines = [`${printer.model.name} ${printer.serial} at ${printer.host}`];
	lines.push(`  ${summary(status)}`);
	for (const unit of status.ams.units) {
		const trays = unit.trays
			.map((t) => (t.empty ? "empty" : describeTray(t)))
			.join(", ");
		const notes = [
			unit.humidity !== null && `${unit.humidity}% humidity`,
			unit.drying?.active && `drying, ${unit.drying.remainingMinutes} min left`,
		].filter(Boolean);
		lines.push(
			`  AMS ${unit.id}: ${trays}${notes.length ? ` (${notes.join(", ")})` : ""}`,
		);
	}
	for (const tray of status.ams.external) {
		if (!tray.empty) lines.push(`  External spool: ${describeTray(tray)}`);
	}
	for (const alert of status.hms) {
		lines.push(
			`  HMS ${alert.code} (${alert.severity}): ${alert.message ?? "unknown code"}`,
		);
	}
	if (status.printError) {
		lines.push(
			`  Print error ${status.printError.code}: ${status.printError.message ?? "unknown code"}`,
		);
	}
	if (status.doorOpen) lines.push("  The door is open");
	const firmware = printer.firmware?.find((m) => m.name === "ota")?.sw_ver;
	const { newVersion } = status.firmware;
	if (firmware) {
		lines.push(
			`  Firmware ${firmware}${newVersion ? ` (${newVersion} is available)` : ""}`,
		);
	}
	if (status.developerMode === false) {
		lines.push("  Developer Mode is off, so the printer ignores most commands");
	}
	return lines.join("\n");
}

async function main(): Promise<void> {
	const { values, positionals } = parseArgs({
		allowPositionals: true,
		options: {
			host: { type: "string" },
			serial: { type: "string" },
			"access-code": { type: "string" },
			model: { type: "string" },
			port: { type: "string" },
			json: { type: "boolean" },
			timeout: { type: "string" },
			help: { type: "boolean", short: "h" },
		},
	});
	const [command, ...rest] = positionals;
	if (values.help || !command) {
		process.stdout.write(HELP);
		return;
	}

	switch (command) {
		case "discover": {
			const timeout =
				typeof values.timeout === "string"
					? positiveInteger("--timeout", values.timeout)
					: 10_000;
			if (!values.json) {
				process.stderr.write(`Listening for ${timeout / 1000} seconds...\n`);
			}
			const printers = await discoverPrinters({
				timeout,
				onPrinter: (p) => {
					if (values.json) return;
					process.stdout.write(
						`${p.name ?? "(unnamed)"}\t${p.model ?? p.modelCode ?? "?"}\t${p.host}\t${p.serial}\n`,
					);
				},
			});
			if (values.json) {
				process.stdout.write(`${JSON.stringify(printers, null, 2)}\n`);
			} else if (printers.length === 0) {
				process.stderr.write(
					"No printers found. They only announce themselves on the same subnet.\n",
				);
			}
			return;
		}

		case "status": {
			const printer = new BambuPrinter(connectionOptions(values));
			await printer.connect();
			await printer.getVersion().catch(() => {});
			process.stdout.write(
				values.json
					? `${JSON.stringify({ status: printer.status, raw: printer.raw }, null, 2)}\n`
					: `${details(printer)}\n`,
			);
			await printer.disconnect();
			return;
		}

		case "watch": {
			const printer = new BambuPrinter({
				...connectionOptions(values),
				reconnect: true,
			});
			if (values.json) {
				printer.on("report", (message) => {
					process.stdout.write(`${JSON.stringify(message)}\n`);
				});
			} else {
				let last = "";
				printer.on("status", (status) => {
					const line = summary(status);
					if (line === last) return;
					last = line;
					process.stdout.write(`${new Date().toLocaleTimeString()}  ${line}\n`);
				});
				printer.on("disconnect", () =>
					process.stderr.write("Disconnected, retrying...\n"),
				);
			}
			await printer.connect();
			// Runs until Ctrl-C, or until the printer ends the session for good
			// (for example, the access code changed).
			const stoppedByUser = await new Promise<boolean>((resolve) => {
				process.once("SIGINT", () => resolve(true));
				printer.once("close", () => resolve(false));
			});
			await printer.disconnect();
			if (!stoppedByUser) fail("The printer closed the connection.");
			return;
		}

		case "snapshot": {
			const file = rest[0] ?? "snapshot.jpg";
			const printer = new BambuPrinter(connectionOptions(values));
			const frame = await printer.camera.snapshot();
			await writeFile(file, frame.data);
			process.stdout.write(`Saved ${file} (${frame.data.length} bytes)\n`);
			return;
		}

		default:
			fail(`Unknown command "${command}". Run bambu-js --help for usage.`);
	}
}

main().catch((error: unknown) => {
	if (error instanceof BambuError) fail(`${error.code}: ${error.message}`);
	fail(error instanceof Error ? error.message : String(error));
});
