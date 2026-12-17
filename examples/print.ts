/**
 * Uploads a sliced 3MF and prints it, then follows progress until it ends.
 *
 *   pnpm tsx examples/print.ts ./benchy.3mf [plate]
 */
import { BambuPrinter } from "bambu-js";
import { options } from "./env";

const [file, plate = "1"] = process.argv.slice(2);
if (!file) {
	console.error("Usage: tsx examples/print.ts <file.3mf> [plate]");
	process.exit(1);
}

await using printer = new BambuPrinter(options);
await printer.connect();

if (!["idle", "finished", "failed"].includes(printer.status.state)) {
	console.error(`The printer is busy (${printer.status.state}).`);
	process.exit(1);
}

await printer.uploadAndPrint(file, {
	plate: Number(plate),
	onProgress: ({ bytes, total }) => {
		if (total)
			process.stdout.write(`\rUploading ${Math.round((bytes / total) * 100)}%`);
	},
});
console.log("\nUploaded. Waiting for the print to start...");

await printer.waitFor(
	(s) => s.state === "preparing" || s.state === "printing",
	{
		timeout: 120_000,
	},
);

printer.on("status", (s) => {
	process.stdout.write(`\r${s.stage?.name ?? s.state} · ${s.job.progress}%   `);
});

const done = await printer.waitFor(
	(s) => s.state === "finished" || s.state === "failed",
);
console.log(`\nPrint ${done.state}.`);
