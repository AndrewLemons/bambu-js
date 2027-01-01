/**
 * An in-process stand-in for a Bambu Lab printer: MQTT over TLS, implicit
 * FTPS, and the port-6000 JPEG camera, all on ephemeral localhost ports.
 */
import { mkdtemp, rm } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer, type Server, type TLSSocket } from "node:tls";
import { Aedes } from "aedes";
import { FtpSrv } from "ftp-srv";
import { generate } from "selfsigned";
import { authPacket } from "../../src/camera/jpeg";
import { mergeReport } from "../../src/state/merge";
import type { PrintReport } from "../../src/state/report";

type Message = Record<string, Record<string, unknown>>;

export interface FakePrinterOptions {
	serial?: string;
	accessCode?: string;
	state?: PrintReport;
	/**
	 * Return a reply section to override the default reply, or `null` to send
	 * nothing.
	 */
	onRequest?: (
		section: string,
		body: Record<string, unknown>,
	) => Record<string, unknown> | null | undefined;
}

export interface FakePrinter {
	host: string;
	serial: string;
	accessCode: string;
	mqttPort: number;
	ftpPort: number;
	cameraPort: number;
	ftpRoot: string;
	state: PrintReport;
	/** Every request payload received, in order. */
	requests: Message[];
	/** Publishes a status delta and merges it into `state`. */
	report(delta: PrintReport): void;
	/** Publishes an arbitrary message on the report topic. */
	send(message: Record<string, unknown>): void;
	/** Drops every MQTT client connection. */
	dropClients(): void;
	/** Frames the camera will send, in order, looping. */
	cameraFrames: Buffer[];
	/** When set, logins are refused with this MQTT 3.1.1 return code. */
	refuseWith: number | undefined;
	close(): Promise<void>;
}

export const DEFAULT_STATE: PrintReport = {
	gcode_state: "IDLE",
	mc_percent: 0,
	mc_remaining_time: 0,
	nozzle_temper: 24.5,
	nozzle_target_temper: 0,
	bed_temper: 22,
	bed_target_temper: 0,
	chamber_temper: 5,
	cooling_fan_speed: "0",
	big_fan1_speed: "0",
	big_fan2_speed: "0",
	heatbreak_fan_speed: "0",
	spd_lvl: 2,
	spd_mag: 100,
	stg_cur: -1,
	wifi_signal: "-48dBm",
	sdcard: true,
	nozzle_diameter: "0.4",
	nozzle_type: "stainless_steel",
	lights_report: [{ node: "chamber_light", mode: "off" }],
	hms: [],
	ams: {
		ams: [
			{
				id: "0",
				humidity: "4",
				temp: "26.1",
				tray: [
					{
						id: "0",
						tray_type: "PLA",
						tray_color: "FF6A13FF",
						tray_sub_brands: "PLA Basic",
						tray_info_idx: "GFA00",
						remain: 80,
						nozzle_temp_min: "190",
						nozzle_temp_max: "230",
					},
					{ id: "1", tray_type: "", tray_color: "00000000" },
					{ id: "2" },
					{ id: "3" },
				],
			},
		],
		tray_now: "255",
	},
	vt_tray: { id: "254", tray_type: "PETG", tray_color: "000000FF" },
	ipcam: { ipcam_record: "enable", timelapse: "disable" },
};

/** The smallest JPEG-shaped buffer: SOI, a byte of "data", and EOI. */
export function fakeJpeg(marker: number): Buffer {
	return Buffer.from([0xff, 0xd8, marker, 0x00, 0xff, 0xd9]);
}

function listen(server: { listen: Server["listen"] }): Promise<number> {
	return new Promise((resolve) => {
		const s = server as Server;
		s.listen(0, "127.0.0.1", () => resolve((s.address() as AddressInfo).port));
	});
}

// ftp-srv logs through bunyan; keep test output quiet.
const quietLogger = {
	child: () => quietLogger,
	trace() {},
	debug() {},
	info() {},
	warn() {},
	error() {},
};

export async function startFakePrinter(
	options: FakePrinterOptions = {},
): Promise<FakePrinter> {
	const serial = options.serial ?? "01P00A000000001";
	const accessCode = options.accessCode ?? "12345678";
	const { private: key, cert } = await generate(
		[{ name: "commonName", value: serial }],
		{ keySize: 2048 },
	);
	const topicReport = `device/${serial}/report`;
	const topicRequest = `device/${serial}/request`;

	const broker = await Aedes.createBroker({
		authenticate: (_client, username, password, done) => {
			const ok = username === "bblp" && password?.toString() === accessCode;
			if (ok && fake.refuseWith === undefined) return done(null, true);
			const error = Object.assign(new Error("Connection refused"), {
				returnCode: fake.refuseWith ?? 5,
			});
			done(error as never, false);
		},
	});
	const mqttServer = createServer({ key, cert }, broker.handle as never);
	const mqttPort = await listen(mqttServer);

	const fake: FakePrinter = {
		host: "127.0.0.1",
		serial,
		accessCode,
		mqttPort,
		ftpPort: 0,
		cameraPort: 0,
		ftpRoot: "",
		state: mergeReport({}, options.state ?? DEFAULT_STATE),
		requests: [],
		cameraFrames: [fakeJpeg(1), fakeJpeg(2), fakeJpeg(3)],
		refuseWith: undefined,
		send(message) {
			broker.publish(
				{
					cmd: "publish",
					topic: topicReport,
					payload: Buffer.from(JSON.stringify(message)),
					qos: 0,
					retain: false,
					dup: false,
				},
				() => {},
			);
		},
		report(delta) {
			fake.state = mergeReport(fake.state, delta);
			fake.send({ print: { command: "push_status", msg: 1, ...delta } });
		},
		dropClients() {
			for (const client of Object.values(
				(broker as unknown as { clients: Record<string, { close(): void }> })
					.clients,
			)) {
				client.close();
			}
		},
		async close() {
			await Promise.all([
				new Promise<void>((resolve) => broker.close(() => resolve())),
				new Promise<void>((resolve) => mqttServer.close(() => resolve())),
				new Promise<void>((resolve) => cameraServer.close(() => resolve())),
				ftp.close().catch(() => {}),
			]);
			await rm(fake.ftpRoot, { recursive: true, force: true });
		},
	};

	broker.on("publish", (packet, client) => {
		if (!client || packet.topic !== topicRequest) return;
		const message = JSON.parse(packet.payload.toString()) as Message;
		fake.requests.push(message);
		for (const [section, body] of Object.entries(message)) {
			const sequence_id = body.sequence_id;
			const custom = options.onRequest?.(section, body);
			if (custom === null) continue;
			if (custom) {
				fake.send({ [section]: { sequence_id, ...custom } });
				continue;
			}
			if (section === "pushing" && body.command === "pushall") {
				fake.send({
					print: { ...fake.state, command: "push_status", msg: 0, sequence_id },
				});
			} else if (section === "info" && body.command === "get_version") {
				fake.send({
					info: {
						command: "get_version",
						sequence_id,
						module: [{ name: "ota", sw_ver: "01.08.00.00", sn: serial }],
						result: "success",
					},
				});
			} else {
				fake.send({
					[section]: { ...body, result: "success", reason: "" },
				});
				if (section === "print" && body.command === "pause") {
					fake.report({ gcode_state: "PAUSE" });
				}
				if (section === "print" && body.command === "resume") {
					fake.report({ gcode_state: "RUNNING" });
				}
			}
		}
	});

	// Camera: expects the 80-byte login, then streams frames.
	const expectedAuth = authPacket(accessCode);
	const cameraServer = createServer({ key, cert }, (socket: TLSSocket) => {
		let received = Buffer.alloc(0);
		let timer: NodeJS.Timeout | undefined;
		socket.on("error", () => {});
		socket.on("close", () => clearInterval(timer));
		socket.on("data", (chunk) => {
			if (timer) return;
			received = Buffer.concat([received, chunk]);
			if (received.length < 80) return;
			if (!received.subarray(0, 80).equals(expectedAuth)) {
				socket.end();
				return;
			}
			let index = 0;
			const sendFrame = () => {
				const frame = fake.cameraFrames[index++ % fake.cameraFrames.length];
				if (!frame) return;
				const header = Buffer.alloc(16);
				header.writeUInt32LE(frame.length, 0);
				socket.write(Buffer.concat([header, frame]));
			};
			sendFrame();
			timer = setInterval(sendFrame, 20);
		});
	});
	fake.cameraPort = await listen(cameraServer);

	// FTPS with implicit TLS, rooted in a temp directory.
	fake.ftpRoot = await mkdtemp(join(tmpdir(), "bambu-js-ftp-"));
	const ftpProbe = createServer({ key, cert });
	const ftpPort = await listen(ftpProbe);
	await new Promise<void>((resolve) => ftpProbe.close(() => resolve()));
	// ftp-srv adds process signal handlers per instance.
	process.setMaxListeners(50);
	const ftp = new FtpSrv({
		url: `ftps://127.0.0.1:${ftpPort}`,
		tls: { key, cert },
		pasv_url: "127.0.0.1",
		pasv_min: 40_000,
		pasv_max: 49_000,
		anonymous: false,
		greeting: "fake printer",
		log: quietLogger as never,
	});
	ftp.on("login", ({ username, password }, resolve, reject) => {
		if (username === "bblp" && password === accessCode) {
			resolve({ root: fake.ftpRoot });
		} else {
			reject(new Error("Login incorrect"));
		}
	});
	await ftp.listen();
	fake.ftpPort = ftpPort;

	return fake;
}
