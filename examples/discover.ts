/**
 * Lists printers announcing themselves on the local network.
 *
 *   pnpm tsx examples/discover.ts
 */
import { discoverPrinters } from "bambu-js";

console.log("Listening for 10 seconds...");
await discoverPrinters({
	onPrinter: (printer) => {
		console.log(
			`${printer.name ?? "(unnamed)"}  ${printer.model ?? printer.modelCode}  ${printer.host}  ${printer.serial}`,
		);
	},
});
