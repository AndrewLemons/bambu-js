import { defineConfig } from "tsdown";

export default defineConfig([
	{
		entry: ["src/index.ts"],
		format: ["esm", "cjs"],
		platform: "node",
		target: "node20",
		dts: true,
		clean: true,
	},
	{
		// The CLI imports the library by name so it isn't bundled twice.
		entry: ["src/cli.ts"],
		format: ["esm"],
		platform: "node",
		target: "node20",
		dts: false,
		clean: false,
		external: ["bambu-js"],
	},
]);
