# bambu-js

[![npm](https://img.shields.io/npm/v/bambu-js)](https://www.npmjs.com/package/bambu-js)
[![CI](https://github.com/AndrewLemons/bambu-js/actions/workflows/ci.yml/badge.svg)](https://github.com/AndrewLemons/bambu-js/actions/workflows/ci.yml)
[![downloads](https://img.shields.io/npm/dm/bambu-js)](https://www.npmjs.com/package/bambu-js)

Control Bambu Lab 3D printers from Node.js over your local network. Read live status, start and control prints, move files on and off the printer, grab camera frames, and find printers automatically. Everything runs on your LAN; no Bambu account or cloud connection is involved.

```ts
import { BambuPrinter } from "bambu-js";

const printer = new BambuPrinter({
	host: "192.168.1.50",
	serial: "01P00A000000000",
	accessCode: "12345678",
});

await printer.connect();
console.log(printer.status.state); // "idle"

await printer.uploadAndPrint("./benchy.3mf");

printer.on("stateChange", (state) => {
	if (state === "finished") console.log("Benchy is done");
});
```

## Install

```sh
npm install bambu-js
```

It needs Node.js 20 or newer and works with both `import` and `require`. To use the camera on X1, H2, P2S, or X2D printers you also need [ffmpeg](https://ffmpeg.org/download.html) on your PATH.

## Before you connect

You need three things from the printer's touchscreen:

- **IP address** and **access code**: Settings › Network (WLAN on some models).
- **Serial number**: Settings › Device.

Or run `discoverPrinters()` to find the address and serial for you (see [below](#find-printers-on-the-network)).

Firmware released since early 2025 only accepts commands from third-party software in **LAN Only Mode with Developer Mode** switched on. Without it you can still read status, but commands like pausing or starting a print are ignored. [Getting started](docs/getting-started.md) walks through the settings.

## What you can do

### Watch status

`connect()` waits for the printer's first full report, so `printer.status` is ready as soon as it resolves. After that it updates on its own.

```ts
const { status } = printer;

status.state; // "idle" | "preparing" | "printing" | "paused" | "finished" | "failed" | ...
status.job; // { name, progress, remainingMinutes, layer, totalLayers, ... }
status.nozzles; // [{ id, temperature: { current, target }, diameter, material }]
status.bed; // { current, target }
status.ams.units; // AMS units with humidity and trays (material, colour, remaining)
status.hms; // active alerts, with readable messages

printer.on("status", (status, previous) => {
	/* every update */
});
```

The status object looks the same on every model, so code written for a P1S works on an H2D. When you need a field it doesn't cover, `printer.raw` has the printer's complete report, merged from every update. More in [Status and events](docs/status.md).

### Control prints

```ts
await printer.pause();
await printer.resume();
await printer.stop();

await printer.setSpeed("sport");
await printer.setLight("chamber_light", true);
await printer.setBedTemperature(60);
await printer.setFan("partCooling", 50);
await printer.sendGcode(["G28", "M400"]);

// Wait for something to happen
await printer.waitFor((s) => s.state === "paused", { timeout: 30_000 });
```

### Print a file

```ts
// Upload and start in one go
await printer.uploadAndPrint("./part.3mf", { plate: 2 });

// Or print something that's already on the printer, choosing AMS trays
await printer.print({
	file: "/part.3mf",
	amsMapping: [0, 2], // filament 1 from tray 0, filament 2 from tray 2
	bedType: "textured_plate",
	timelapse: true,
});
```

The 3MF needs to be sliced (exported with "Export plate sliced file" or sent from Bambu Studio or OrcaSlicer). See [Printing](docs/printing.md) for AMS mapping and the other options.

### Manage files

```ts
const entries = await printer.files.list("/");
await printer.files.upload("./part.3mf", "/jobs/part.3mf");
const timelapse = await printer.files.download(
	"/timelapse/video_2026-01-01.mp4",
);
await printer.files.delete("/jobs/part.3mf");
```

### Use the camera

```ts
const frame = await printer.camera.snapshot();
await writeFile("snapshot.jpg", frame.data);

for await (const frame of printer.camera.frames({ fps: 5 })) {
	sendToBrowser(frame.data);
	if (stopped) break; // closes the stream
}
```

See [Files and camera](docs/files-and-camera.md).

### Find printers on the network

```ts
import { discoverPrinters } from "bambu-js";

const found = await discoverPrinters({ timeout: 5000 });
// [{ host: "192.168.1.50", serial: "01P00A...", model: "P1S", name: "Workshop", ... }]
```

You still need the access code from the printer's screen to connect.

### Handle errors

Every error is a `BambuError` with a `code` you can switch on:

```ts
import { BambuError } from "bambu-js";

try {
	await printer.connect();
} catch (error) {
	if (error instanceof BambuError && error.code === "AUTHENTICATION_FAILED") {
		console.error(
			"Wrong access code. Check Settings › Network on the printer.",
		);
	}
}
```

[Troubleshooting](docs/troubleshooting.md) lists the codes and what usually causes each one.

### From the command line

The package ships a small `bambu-js` command, handy for checking a printer before you write any code:

```sh
npx bambu-js discover
npx bambu-js status --host 192.168.1.50 --serial 01P00A000000001 --access-code 12345678
```

`status`, `watch`, and `snapshot` read the connection details from `--host`, `--serial`, and `--access-code`, or from `BAMBU_HOST`, `BAMBU_SERIAL`, and `BAMBU_ACCESS_CODE`. Add `--json` for machine-readable output, or run `npx bambu-js --help` for everything else.

## Supported printers

| Model              | Camera | Notes                                                                   |
| ------------------ | ------ | ----------------------------------------------------------------------- |
| A1, A1 mini        | JPEG   |                                                                         |
| A2L                | JPEG   | Pass `model: "A2L"`                                                     |
| P1P, P1S           | JPEG   |                                                                         |
| P2S                | RTSP   | Pass `model: "P2S"`. TLS is capped at 1.2 to work around a firmware bug |
| X1, X1 Carbon, X1E | RTSP   | Pass `model: "X1"` for the non-Carbon X1                                |
| X2D                | RTSP   | Pass `model: "X2D"`                                                     |
| H2D, H2D Pro       | RTSP   | Pass `model: "H2D_PRO"` for the Pro                                     |
| H2S                | RTSP   | Pass `model: "H2S"`                                                     |
| H2C                | RTSP   | Pass `model: "H2C"`                                                     |

The model is detected from the serial number when its prefix is known. For the rest, pass `model`. JPEG cameras work out of the box. RTSP cameras need ffmpeg and "LAN Mode Liveview" switched on at the printer.

The P1S and H2D have seen the most real-world use. The other models use the same protocol, and their known differences (file URLs, AMS mapping, nozzle layout, report shape) are handled, but if something's off on your printer, please [open an issue](https://github.com/AndrewLemons/bambu-js/issues/new/choose) with a sample report.

## Documentation

- [Getting started](docs/getting-started.md): printer settings, first connection, and connection options
- [Status and events](docs/status.md): the status object, raw reports, events, and `waitFor`
- [Printing](docs/printing.md): starting prints, AMS mapping, and print control
- [Files and camera](docs/files-and-camera.md)
- [Troubleshooting](docs/troubleshooting.md): error codes and common fixes
- [Migrating from v3](docs/migrating-from-v3.md)
- [API reference](https://andrewlemons.github.io/bambu-js/)
- [Examples](https://github.com/AndrewLemons/bambu-js/tree/main/examples)

## Contributing

Bug reports and pull requests are welcome, especially from owners of models with little testing so far. [CONTRIBUTING.md](CONTRIBUTING.md) covers setup, tests (they run against a fake printer, so you don't need hardware), and how releases work.

## License

[MIT](LICENSE.md). bambu-js isn't affiliated with or endorsed by Bambu Lab.
