/**
 * Prints a one-line summary whenever the printer's state changes.
 *
 *   pnpm tsx examples/status.ts
 */
import { BambuPrinter, type PrinterStatus } from "bambu-js";
import { options } from "./env";

function summarize(status: PrinterStatus): string {
	const nozzle = status.nozzles
		.map((n) => `${n.temperature.current ?? "?"}°C`)
		.join(" / ");
	const parts = [
		status.state,
		status.stage?.name,
		status.job.name && `${status.job.name} ${status.job.progress}%`,
		status.job.remainingMinutes !== null &&
			`${status.job.remainingMinutes} min left`,
		`nozzle ${nozzle}`,
		`bed ${status.bed.current ?? "?"}°C`,
	];
	return parts.filter(Boolean).join(" · ");
}

await using printer = new BambuPrinter(options);
printer.on("disconnect", () => console.log("Connection lost, retrying..."));
printer.on("error", (error) =>
	console.error(`${error.code}: ${error.message}`),
);

await printer.connect();
console.log(`Connected to ${printer.model.name} at ${printer.host}`);
console.log(summarize(printer.status));

let last = "";
printer.on("status", (status) => {
	const line = summarize(status);
	if (line !== last) console.log(line);
	last = line;
});

for (const alert of printer.status.hms) {
	console.log(
		`HMS ${alert.code} (${alert.severity}): ${alert.message ?? "unknown"}`,
	);
}

await new Promise((resolve) => process.once("SIGINT", resolve));
