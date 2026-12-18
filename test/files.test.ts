import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FileClient } from "../src/files";
import { type FakePrinter, startFakePrinter } from "./support/fake-printer";

describe("FileClient", () => {
	let fake: FakePrinter;
	let local: string;
	let files: FileClient;

	beforeAll(async () => {
		fake = await startFakePrinter();
		local = await mkdtemp(join(tmpdir(), "bambu-js-local-"));
		files = new FileClient({
			host: fake.host,
			accessCode: fake.accessCode,
			port: fake.ftpPort,
		});
	});
	afterAll(async () => {
		await files.close();
		await fake.close();
		await rm(local, { recursive: true, force: true });
	});

	it("uploads from a path, a buffer, and a stream", async () => {
		const source = join(local, "part.3mf");
		await writeFile(source, "path contents");
		const progress: number[] = [];
		await files.upload(source, "/part.3mf", {
			onProgress: ({ bytes, total }) => {
				expect(total).toBe(13);
				progress.push(bytes);
			},
		});
		await files.upload(
			Buffer.from("buffer contents"),
			"/jobs/nested/buffer.3mf",
		);
		await files.upload(Readable.from(["stream ", "contents"]), "stream.gcode");

		expect(await readFile(join(fake.ftpRoot, "part.3mf"), "utf8")).toBe(
			"path contents",
		);
		expect(
			await readFile(join(fake.ftpRoot, "jobs/nested/buffer.3mf"), "utf8"),
		).toBe("buffer contents");
		expect(await readFile(join(fake.ftpRoot, "stream.gcode"), "utf8")).toBe(
			"stream contents",
		);
		expect(progress.at(-1)).toBe(13);
	});

	it("lists directories", async () => {
		const root = await files.list();
		expect(root.map((e) => [e.name, e.type]).sort()).toEqual([
			["jobs", "directory"],
			["part.3mf", "file"],
			["stream.gcode", "file"],
		]);
		const nested = await files.list("jobs/nested");
		expect(nested).toEqual([
			expect.objectContaining({
				name: "buffer.3mf",
				path: "/jobs/nested/buffer.3mf",
				type: "file",
				size: 15,
			}),
		]);
	});

	it("downloads to memory and to disk", async () => {
		expect((await files.download("/part.3mf")).toString()).toBe(
			"path contents",
		);
		const target = join(local, "out/copy.3mf");
		await files.downloadTo("/part.3mf", target);
		expect(await readFile(target, "utf8")).toBe("path contents");
	});

	it("checks existence, renames, and deletes", async () => {
		expect(await files.exists("/part.3mf")).toBe(true);
		expect(await files.exists("/missing.3mf")).toBe(false);
		expect(await files.exists("/no/such/dir/file")).toBe(false);
		await files.rename("/stream.gcode", "/renamed.gcode");
		expect(await files.exists("/renamed.gcode")).toBe(true);
		await files.delete("/renamed.gcode");
		expect(await files.exists("/renamed.gcode")).toBe(false);
		await files.mkdir("/a/b");
		expect(await files.exists("/a/b")).toBe(true);
		await files.deleteDirectory("/a");
		expect(await files.exists("/a")).toBe(false);
	});

	it("doesn't leave partial files behind when a download fails", async () => {
		const target = join(local, "missing.3mf");
		await expect(
			files.downloadTo("/missing.3mf", target),
		).rejects.toMatchObject({
			code: "FILE_NOT_FOUND",
		});
		expect(await readdir(local)).not.toContainEqual(
			expect.stringContaining("missing"),
		);
		// Writing over a directory fails locally without an unhandled rejection.
		await expect(files.downloadTo("/part.3mf", local)).rejects.toBeDefined();
	});

	it("reports missing files", async () => {
		await expect(files.download("/nope.3mf")).rejects.toMatchObject({
			code: "FILE_NOT_FOUND",
		});
		// The client keeps working after a failure.
		expect(await files.exists("/part.3mf")).toBe(true);
	});

	it("runs concurrent calls one at a time", async () => {
		const results = await Promise.all([
			files.upload(Buffer.from("1"), "/c1"),
			files.upload(Buffer.from("2"), "/c2"),
			files.list("/"),
		]);
		expect(results[2].map((e) => e.name)).toEqual(
			expect.arrayContaining(["c1", "c2"]),
		);
	});

	it("rejects a wrong access code", async () => {
		const bad = new FileClient({
			host: fake.host,
			accessCode: "nope",
			port: fake.ftpPort,
		});
		await expect(bad.list()).rejects.toMatchObject({
			code: "AUTHENTICATION_FAILED",
		});
		await bad.close();
	});

	it("validates options", () => {
		expect(() => new FileClient({ host: "", accessCode: "x" })).toThrow(/host/);
	});
});
