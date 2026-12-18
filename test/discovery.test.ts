import { createSocket } from "node:dgram";
import { describe, expect, it } from "vitest";
import { discoverPrinters, parseAnnouncement } from "../src/discovery";

const ANNOUNCEMENT = [
	"NOTIFY * HTTP/1.1",
	"HOST: 239.255.255.250:1990",
	"Server: UPnP/1.0",
	"Location: 192.168.1.50",
	"NT: urn:bambulab-com:device:3dprinter:1",
	"USN: 01P00A000000001",
	"Cache-Control: max-age=1800",
	"DevModel.bambu.com: C12",
	"DevName.bambu.com: Workshop P1S",
	"DevSignal.bambu.com: -44",
	"DevConnect.bambu.com: lan",
	"DevBind.bambu.com: free",
	"DevVersion.bambu.com: 01.08.00.00",
	"",
	"",
].join("\r\n");

describe("parseAnnouncement", () => {
	it("reads Bambu SSDP announcements", () => {
		expect(parseAnnouncement(ANNOUNCEMENT)).toMatchObject({
			host: "192.168.1.50",
			serial: "01P00A000000001",
			name: "Workshop P1S",
			model: "P1S",
			modelCode: "C12",
			firmware: "01.08.00.00",
			signal: -44,
			connection: "lan",
		});
	});

	it("falls back to the sender address", () => {
		const message = ANNOUNCEMENT.replace("Location: 192.168.1.50\r\n", "");
		expect(parseAnnouncement(message, "10.0.0.9")?.host).toBe("10.0.0.9");
	});

	it("ignores other devices and other messages", () => {
		expect(parseAnnouncement("M-SEARCH * HTTP/1.1\r\n\r\n")).toBeUndefined();
		expect(
			parseAnnouncement(
				"NOTIFY * HTTP/1.1\r\nNT: upnp:rootdevice\r\nUSN: uuid:1\r\n",
			),
		).toBeUndefined();
	});
});

describe("discoverPrinters", () => {
	it("collects printers until the timeout", async () => {
		const port = 20_000 + Math.floor(Math.random() * 20_000);
		const seen: string[] = [];
		const discovery = discoverPrinters({
			port,
			timeout: 400,
			onPrinter: (p) => seen.push(p.serial),
		});
		const sender = createSocket("udp4");
		await new Promise((resolve) => setTimeout(resolve, 100));
		for (let i = 0; i < 2; i++) {
			sender.send(Buffer.from(ANNOUNCEMENT), port, "127.0.0.1");
		}
		const printers = await discovery;
		sender.close();
		expect(printers.map((p) => p.serial)).toEqual(["01P00A000000001"]);
		expect(seen).toEqual(["01P00A000000001"]);
	});

	it("stops when aborted", async () => {
		const controller = new AbortController();
		const discovery = discoverPrinters({ port: 0, signal: controller.signal });
		controller.abort();
		await expect(discovery).resolves.toEqual([]);
	});
});
