import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readProject } from "../src";
import { makeZip, PROJECT_FILES } from "./support/zip";

describe("readProject", () => {
	it("reads plates, filaments, and objects", async () => {
		const { plates } = await readProject(makeZip(PROJECT_FILES));
		expect(plates).toHaveLength(1);
		expect(plates[0]).toMatchObject({
			index: 2,
			printSeconds: 2076,
			grams: 11.22,
			printer: { id: "H2D" },
			nozzleDiameters: [0.4, 0.6],
			bedType: "textured_plate",
			usesSupport: false,
			objects: [{ id: 54, name: 'Cube & "co" > 1' }],
			thumbnail: Buffer.from("png"),
		});
		expect(plates[0]?.filaments).toEqual([
			{
				id: 1,
				material: "PLA",
				color: "#FB02FFFF",
				filamentId: "GFA00",
				name: "Bambu PLA Basic",
				grams: 10.67,
				meters: 3.52,
			},
			{
				id: 3,
				material: "PETG",
				color: "#46A8F9FF",
				filamentId: null,
				name: null,
				grams: 0.55,
				meters: 0.18,
			},
		]);
	});

	it.each([{ zip64: true }, { store: true }])(
		"reads archives written with %o",
		async (options) => {
			const { plates } = await readProject(makeZip(PROJECT_FILES, options));
			expect(plates[0]?.thumbnail).toEqual(Buffer.from("png"));
		},
	);

	it("reads from a path, and from a view into a larger buffer", async () => {
		const zip = makeZip(PROJECT_FILES);
		const dir = await mkdtemp(join(tmpdir(), "bambu-js-"));
		try {
			const path = join(dir, "a.3mf");
			await writeFile(path, zip);
			expect((await readProject(path)).plates).toHaveLength(1);
		} finally {
			await rm(dir, { recursive: true });
		}
		const padded = new Uint8Array(zip.length + 10);
		padded.set(zip, 10);
		expect((await readProject(padded.subarray(10))).plates).toHaveLength(1);
	});

	it("explains what's wrong with a bad file", async () => {
		const code = "INVALID_ARGUMENT";
		await expect(readProject(Buffer.from("nope"))).rejects.toMatchObject({
			code,
			message: expect.stringContaining("ZIP"),
		});
		await expect(
			readProject(makeZip({ "3D/3dmodel.model": "<model/>" })),
		).rejects.toMatchObject({
			code,
			message: expect.stringContaining("isn't sliced"),
		});
		const damaged = makeZip(PROJECT_FILES);
		damaged.fill(0xff, 30, 200);
		await expect(readProject(damaged)).rejects.toMatchObject({ code });
	});
});
