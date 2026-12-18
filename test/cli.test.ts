import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type FakePrinter, startFakePrinter } from "./support/fake-printer";

const run = promisify(execFile);
const tsx = new URL("../node_modules/.bin/tsx", import.meta.url).pathname;
const cli = new URL("../src/cli.ts", import.meta.url).pathname;

async function bambu(args: string[], env: Record<string, string> = {}) {
	try {
		const { stdout, stderr } = await run(tsx, [cli, ...args], {
			env: {
				...process.env,
				BAMBU_HOST: "",
				BAMBU_SERIAL: "",
				BAMBU_ACCESS_CODE: "",
				...env,
			},
		});
		return { code: 0, stdout, stderr };
	} catch (error) {
		const e = error as { code: number; stdout: string; stderr: string };
		return { code: e.code, stdout: e.stdout, stderr: e.stderr };
	}
}

describe("CLI", () => {
	let fake: FakePrinter;
	beforeAll(async () => {
		fake = await startFakePrinter();
	});
	afterAll(() => fake.close());

	const connection = () => [
		"--host",
		fake.host,
		"--port",
		String(fake.mqttPort),
		"--serial",
		fake.serial,
		"--access-code",
		fake.accessCode,
	];

	it("prints help", async () => {
		const result = await bambu(["--help"]);
		expect(result.code).toBe(0);
		expect(result.stdout).toMatch(/Usage: bambu-js <command>/);
	});

	it("explains missing connection details and unknown commands", async () => {
		expect((await bambu(["status"])).stderr).toMatch(
			/Missing connection details/,
		);
		const unknown = await bambu(["frobnicate"]);
		expect(unknown.code).toBe(1);
		expect(unknown.stderr).toMatch(/Unknown command "frobnicate"/);
		const badTimeout = await bambu(["discover", "--timeout", "soon"]);
		expect(badTimeout.code).toBe(1);
		expect(badTimeout.stderr).toMatch(
			/--timeout must be a positive whole number/,
		);
	});

	it("prints status", async () => {
		const result = await bambu(["status", ...connection()]);
		expect(result.code).toBe(0);
		expect(result.stdout).toMatch(/P1S 01P00A000000001 at 127\.0\.0\.1/);
		expect(result.stdout).toMatch(/idle · nozzle 24\.5°C · bed 22°C/);
		expect(result.stdout).toMatch(/AMS 0: PLA #FF6A13FF, empty/);
		expect(result.stdout).toMatch(/Firmware 01\.08\.00\.00/);
	});

	it("prints status as JSON", async () => {
		const result = await bambu(["status", "--json", ...connection()]);
		const parsed = JSON.parse(result.stdout);
		expect(parsed.status.state).toBe("idle");
		expect(parsed.raw.wifi_signal).toBe("-48dBm");
	});

	it("reports errors with their code", async () => {
		const result = await bambu([
			"status",
			...connection().slice(0, -1),
			"wrong",
		]);
		expect(result.code).toBe(1);
		expect(result.stderr).toMatch(/^AUTHENTICATION_FAILED:/);
	});
});
