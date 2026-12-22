# bambu-js

[![npm](https://img.shields.io/npm/v/bambu-js)](https://www.npmjs.com/package/bambu-js)
[![CI](https://github.com/AndrewLemons/bambu-js/actions/workflows/ci.yml/badge.svg)](https://github.com/AndrewLemons/bambu-js/actions/workflows/ci.yml)
[![downloads](https://img.shields.io/npm/dm/bambu-js)](https://www.npmjs.com/package/bambu-js)

Control Bambu Lab 3D printers from Node.js over your local network. You can read live status, start and control prints, move files on and off the printer, grab camera frames, and find printers on the network. It talks to the printer directly, so you don't need a Bambu account or an internet connection.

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

It needs Node.js 20 or newer and works with both `import` and `require`. The camera on X1, H2, P2S, and X2D printers also needs [ffmpeg](https://ffmpeg.org/download.html) on your PATH.

## Before you connect

You need three things from the printer's touchscreen. The IP address and access code are under Settings › Network (WLAN on some models), and the serial number is under Settings › Device. [`discoverPrinters()`](#find-printers-on-the-network) can find the address and serial for you, but not the access code.

Firmware released since early 2025 only accepts commands from third-party software when **LAN Only Mode** and **Developer Mode** are both on. Without them you can still read status, but the printer ignores commands like pause or print. [Getting started](docs/getting-started.md) shows where the settings are.

## What you can do

### Watch status

`connect()` waits for the printer's first full report, so `printer.status` is filled in as soon as it resolves. After that it updates with every report.

```ts
const { status } = printer;

status.state; // "idle" | "preparing" | "printing" | "paused" | "finished" | "failed" | ...
status.job; // { name, progress, remainingMinutes, layer, totalLayers, ... }
status.nozzles; // [{ id, active, temperature: { current, target }, diameter, material, tray }]
status.bed; // { current, target }
status.ams.units; // AMS units with humidity, drying, and trays (material, color, remaining)
status.hms; // active alerts, with readable messages and a link to the fix
status.doorOpen; // true, false, or null on models without a sensor
status.settings; // options from the printer's own menus

printer.on("status", (status, previous) => {
	/* every update */
});
printer.on("alert", (alert) => {
	console.warn(alert.message, alert.url);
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

await printer.setChamberTemperature(50);
await printer.setAirDuct("heating");
await printer.updateSettings({ promptSound: false, autoRefill: true });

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

`readProject()` tells you what's in a sliced file before you print it, and `printer.getCurrentPlate()` does the same for the job that's running:

```ts
import { readProject } from "bambu-js";

const { plates } = await readProject("./part.3mf");
plates[0].printSeconds; // 2076
plates[0].filaments; // [{ material: "PLA", color: "#FB02FFFF", grams: 10.67, ... }]
plates[0].objects; // [{ id: 54, name: "Cube" }]
plates[0].thumbnail; // PNG
```

### Look after filament

```ts
await printer.loadFilament(2); // heats to what the filament needs
await printer.startDrying(0, { temperature: 55, hours: 8 });
await printer.setTrayFilament(1, {
	material: "PETG",
	color: "#1E90FF",
	minTemperature: 230,
	maxTemperature: 260,
});
```

### Manage files

```ts
const entries = await printer.files.list("/");
await printer.files.upload("./part.3mf", "/jobs/part.3mf");
const video = await printer.files.download("/timelapse/video_2026-01-01.mp4");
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
		console.error("Wrong access code. Check Settings › Network on the printer.");
	}
}
```

[Troubleshooting](docs/troubleshooting.md) lists the codes and what usually causes each one.

### From the command line

The package includes a `bambu-js` command for checking a printer before you write any code:

```sh
npx bambu-js discover
npx bambu-js status --host 192.168.1.50 --serial 01P00A000000001 --access-code 12345678
```

`status`, `watch`, and `snapshot` take the connection details from `--host`, `--serial`, and `--access-code`, or from the `BAMBU_HOST`, `BAMBU_SERIAL`, and `BAMBU_ACCESS_CODE` environment variables. `--json` prints JSON instead of text. `npx bambu-js --help` lists the rest.

## Supported printers

| Model               | Camera | Notes                                                                                |
| ------------------- | ------ | ------------------------------------------------------------------------------------ |
| A1, A1 mini, A2L    | JPEG   |                                                                                      |
| P1P, P1S            | JPEG   |                                                                                      |
| P2S                 | RTSP   | TLS is capped at 1.2 to work around a firmware bug                                   |
| P3C                 | RTSP   | Hotend rack with 7 slots; untested on a real printer                                 |
| X1, X1 Carbon, X1E  | RTSP   |                                                                                      |
| X2D                 | RTSP   | Dual nozzle                                                                          |
| H2S, H2D, H2D Pro   | RTSP   | H2D and H2D Pro are dual nozzle                                                      |
| H2C                 | RTSP   | Dual nozzle, with a 6-slot hotend rack                                               |
| H3C                 | RTSP   | Hotend rack with 9 slots; untested on a real printer                                 |

bambu-js reads the model from the serial number, so you don't need to pass `model`. JPEG cameras need no setup. RTSP cameras need ffmpeg, and "LAN Mode Liveview" switched on at the printer.

The P1S and H2D have had the most testing on real printers. The other models use the same protocol, and bambu-js handles their known differences in file URLs, AMS mapping, nozzle layout, and report fields. If something is wrong on your printer, please [open an issue](https://github.com/AndrewLemons/bambu-js/issues/new/choose) and include a sample report.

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

Bug reports and pull requests are welcome, especially from people who own the less-tested models. [CONTRIBUTING.md](CONTRIBUTING.md) covers setup, tests, and releases. The tests run against a fake printer, so you don't need hardware to work on the library. Please follow the [code of conduct](CODE_OF_CONDUCT.md), and report security problems privately as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE.md), with [third-party data](THIRD_PARTY_NOTICES.md) from [ha-bambulab](https://github.com/greghesp/ha-bambulab), whose authors worked out much of what the reports mean. bambu-js isn't affiliated with or endorsed by Bambu Lab.
