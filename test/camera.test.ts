import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CameraClient } from "../src/camera";
import { authPacket, isJpeg, JpegFrameParser } from "../src/camera/jpeg";
import { MjpegSplitter, rtspUrl } from "../src/camera/rtsp";
import {
	type FakePrinter,
	fakeJpeg,
	startFakePrinter,
} from "./support/fake-printer";

function framed(jpeg: Buffer): Buffer {
	const header = Buffer.alloc(16);
	header.writeUInt32LE(jpeg.length, 0);
	return Buffer.concat([header, jpeg]);
}

describe("JPEG camera protocol", () => {
	it("builds the login packet", () => {
		const packet = authPacket("12345678");
		expect(packet).toHaveLength(80);
		expect(packet.readUInt32LE(0)).toBe(0x40);
		expect(packet.readUInt32LE(4)).toBe(0x3000);
		expect(packet.toString("ascii", 16, 20)).toBe("bblp");
		expect(packet[20]).toBe(0);
		expect(packet.toString("ascii", 48, 56)).toBe("12345678");
	});

	it("parses frames split across chunks", () => {
		const parser = new JpegFrameParser(1024);
		const stream = Buffer.concat([framed(fakeJpeg(1)), framed(fakeJpeg(2))]);
		expect(parser.push(stream.subarray(0, 10))).toEqual([]);
		expect(parser.push(stream.subarray(10, 25))).toEqual([fakeJpeg(1)]);
		expect(parser.push(stream.subarray(25))).toEqual([fakeJpeg(2)]);
	});

	it("rejects bad frames", () => {
		const tooBig = Buffer.alloc(16);
		tooBig.writeUInt32LE(5000, 0);
		expect(() => new JpegFrameParser(1024).push(tooBig)).toThrow(
			/invalid size/,
		);
		expect(() =>
			new JpegFrameParser(1024).push(framed(Buffer.from("not a jpeg"))),
		).toThrow(/isn't a JPEG/);
		expect(isJpeg(fakeJpeg(1))).toBe(true);
	});
});

describe("MJPEG splitting", () => {
	it("splits concatenated JPEGs and keeps partial ones", () => {
		const splitter = new MjpegSplitter(1024);
		const data = Buffer.concat([Buffer.from([0x00]), fakeJpeg(1), fakeJpeg(2)]);
		expect(splitter.push(data.subarray(0, 9))).toEqual([fakeJpeg(1)]);
		expect(splitter.push(data.subarray(9))).toEqual([fakeJpeg(2)]);
	});

	it("builds the RTSPS URL with an escaped access code", () => {
		expect(rtspUrl("10.0.0.2", "ab/cd")).toBe(
			"rtsps://bblp:ab%2Fcd@10.0.0.2:322/streaming/live/1",
		);
	});
});

describe("CameraClient (JPEG)", () => {
	let fake: FakePrinter;
	beforeAll(async () => {
		fake = await startFakePrinter();
	});
	afterAll(() => fake.close());

	const client = (accessCode = fake.accessCode) =>
		new CameraClient({
			host: fake.host,
			accessCode,
			model: "P1S",
			port: fake.cameraPort,
			timeout: 2000,
		});

	it("captures a snapshot", async () => {
		const frame = await client().snapshot();
		expect(frame.data).toEqual(fakeJpeg(1));
		expect(frame.timestamp).toBeInstanceOf(Date);
	});

	it("skips frames on request", async () => {
		expect((await client().snapshot({ skip: 2 })).data).toEqual(fakeJpeg(3));
	});

	it("streams frames until the loop breaks", async () => {
		const seen: number[] = [];
		for await (const frame of client().frames()) {
			seen.push(frame.data[2] ?? -1);
			if (seen.length === 4) break;
		}
		expect(seen).toEqual([1, 2, 3, 1]);
	});

	it("doesn't time out while the consumer is busy", async () => {
		const camera = new CameraClient({
			host: fake.host,
			accessCode: fake.accessCode,
			model: "P1S",
			port: fake.cameraPort,
			timeout: 200,
		});
		let count = 0;
		for await (const _frame of camera.frames()) {
			if (++count === 3) break;
			await new Promise((resolve) => setTimeout(resolve, 400));
		}
		expect(count).toBe(3);
	});

	it("reports a rejected access code", async () => {
		await expect(client("wrong").snapshot()).rejects.toMatchObject({
			code: "AUTHENTICATION_FAILED",
		});
	});

	it("stops when aborted", async () => {
		const controller = new AbortController();
		const stream = client().frames({ signal: controller.signal });
		await stream.next();
		controller.abort(new Error("stop"));
		await expect(stream.next()).rejects.toThrow("stop");
	});
});

describe("CameraClient (RTSP)", () => {
	let dir: string;
	beforeAll(async () => {
		dir = await mkdtemp(join(tmpdir(), "bambu-js-ffmpeg-"));
	});
	afterAll(() => rm(dir, { recursive: true, force: true }));

	async function fakeFfmpeg(script: string): Promise<string> {
		const path = join(dir, `ffmpeg-${Math.random().toString(36).slice(2)}`);
		await writeFile(path, `#!/bin/sh\n${script}\n`);
		await chmod(path, 0o755);
		return path;
	}

	const client = (ffmpegPath: string) =>
		new CameraClient({
			host: "127.0.0.1",
			accessCode: "12345678",
			model: "X1C",
			ffmpegPath,
			timeout: 2000,
		});

	it("reads frames from ffmpeg's output", async () => {
		const ffmpeg = await fakeFfmpeg(
			String.raw`printf '\377\330\001\000\377\331\377\330\002\000\377\331'; sleep 5`,
		);
		const frame = await client(ffmpeg).snapshot();
		expect(frame.data).toEqual(fakeJpeg(1));
	});

	it("explains a missing ffmpeg", async () => {
		await expect(client(join(dir, "missing")).snapshot()).rejects.toMatchObject(
			{
				code: "FFMPEG_NOT_FOUND",
			},
		);
	});

	it("explains a refused connection", async () => {
		const ffmpeg = await fakeFfmpeg(
			`echo "Connection to tcp://x:322 failed: Connection refused" >&2; exit 1`,
		);
		await expect(client(ffmpeg).snapshot()).rejects.toMatchObject({
			code: "LIVEVIEW_DISABLED",
		});
	});

	it("checks liveview before starting ffmpeg", async () => {
		const camera = new CameraClient({
			host: "127.0.0.1",
			accessCode: "x",
			model: "H2D",
			liveviewEnabled: () => false,
		});
		await expect(camera.snapshot()).rejects.toMatchObject({
			code: "LIVEVIEW_DISABLED",
		});
	});
});
