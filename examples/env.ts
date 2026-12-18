/** Shared connection settings for the examples, read from the environment. */
import type { BambuPrinterOptions, PrinterModel } from "bambu-js";

function required(name: string): string {
	const value = process.env[name];
	if (!value) {
		console.error(`Set ${name} to run this example.`);
		process.exit(1);
	}
	return value;
}

export const options: BambuPrinterOptions = {
	host: required("BAMBU_HOST"),
	serial: required("BAMBU_SERIAL"),
	accessCode: required("BAMBU_ACCESS_CODE"),
	model: process.env.BAMBU_MODEL as PrinterModel | undefined,
};
