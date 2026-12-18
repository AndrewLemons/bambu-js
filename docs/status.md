---
title: Status and events
---

# Status and events

## The status object

`printer.status` is a snapshot of everything the printer has reported, in a shape that's the same on every model. Fields stay `null` until the printer reports them.

```ts
const s = printer.status;

s.state; // "idle", "preparing", "printing", "paused", "finished", "failed", "offline", or "unknown"
s.stage; // { id: 2, name: "Heatbed preheating" } while it works through a print
s.job.name; // "Benchy"
s.job.progress; // 0-100
s.job.remainingMinutes; // 42
s.job.layer; // 17 (of s.job.totalLayers)

s.nozzles; // one entry per nozzle
s.nozzles[0].temperature; // { current: 219, target: 220 }
s.bed; // { current: 60, target: 60 }
s.chamberTemperature; // on models with a chamber sensor, otherwise null

s.fans; // { partCooling: 100, auxiliary: 0, chamber: 30, heatbreak: 100 } in percent
s.speed; // { level: "standard", percent: 100 }
s.lights; // { chamber_light: "on" }
s.wifiSignal; // -52 (dBm)
s.storageMounted; // whether the SD card or USB drive is in
s.camera; // { liveview, recording, timelapse }
```

`state` is a simplified version of the printer's `gcode_state`. `preparing` covers heating, leveling, and calibration before the first layer. During that phase the printer keeps reporting the previous job's progress, so `job.progress` is held at 0 and the layer and time fields are `null` until printing starts. `gcodeState` keeps the raw value if you need it.

### Nozzles

Single-nozzle printers report one entry with id 0. On the H2D and other dual-nozzle printers, id 0 is the right nozzle and id 1 the left.

```ts
for (const nozzle of printer.status.nozzles) {
	console.log(nozzle.id, nozzle.temperature.current, nozzle.diameter, nozzle.material);
}
```

### AMS

```ts
const { ams } = printer.status;

for (const unit of ams.units) {
	console.log(`AMS ${unit.id} (${unit.type}), humidity level ${unit.humidityLevel}`);
	for (const tray of unit.trays) {
		if (tray.empty) continue;
		console.log(`  tray ${tray.id}: ${tray.material} ${tray.color}, ${tray.remaining ?? "?"}% left`);
	}
}

ams.external; // the spool holder(s)
ams.activeTray; // id of the tray feeding the nozzle, or null
```

Tray ids are the numbers the printer uses in commands: `unit * 4 + slot` for regular AMS units, the unit id (128 and up) for an AMS HT, and 254 or 255 for an external spool. Colors are `#RRGGBBAA`, and `null` when the printer doesn't know the color.

### Alerts

`status.hms` lists the active HMS (Health Management System) alerts. These are the numbered warnings the printer shows on its screen:

```ts
for (const alert of printer.status.hms) {
	console.log(alert.code, alert.severity, alert.message);
	// "0300-0100-0001-0007" "fatal" "The heatbed temperature is abnormal; the sensor may have an open circuit."
}
```

The messages come from Bambu Lab's public catalog. A copy ships with the package, and a weekly job checks for updates. `status.printError` holds the separate print error code (`{ code: "0700-8012", message }`), if there is one. `describeHms(code)` and `describePrintError(code)` look up any code directly.

## Raw reports

`printer.raw` is the printer's complete `print` report, merged from every update. P1 and A1 printers only send the fields that changed, and bambu-js merges each update into `raw`, so it always has every field. Use it for fields `status` doesn't cover:

```ts
printer.raw.xcam; // AI detection settings on the X1
printer.raw.upgrade_state; // firmware update progress
```

The `ReportMessage` and `PrintReport` types describe the known fields. Every field is optional, because they vary by model and firmware.

## Events

```ts
printer.on("status", (status, previous) => {}); // after every report
printer.on("stateChange", (state, previous) => {}); // status.state changed
printer.on("report", (message) => {}); // every raw message, including command replies
printer.on("connect", () => {});
printer.on("disconnect", () => {}); // dropped; reconnecting if enabled
printer.on("reconnecting", () => {});
printer.on("close", () => {}); // closed for good
printer.on("error", (error) => {}); // background problems
```

The printer sends a report every second or so while printing, so `status` fires often. Compare against `previous` if you only care about specific changes:

```ts
printer.on("status", (status, previous) => {
	if (status.job.layer !== previous.job.layer) {
		console.log(`Layer ${status.job.layer} of ${status.job.totalLayers}`);
	}
});
```

## Waiting for a state

`waitFor` resolves as soon as a condition holds, checking immediately and then after every report:

```ts
await printer.waitFor((s) => s.state === "printing", { timeout: 120_000 });
await printer.waitFor((s) => (s.bed.current ?? 0) >= 55);
```

It rejects with `TIMEOUT` if `timeout` passes first, or with the abort reason if you pass a `signal` that aborts.

## Firmware versions

```ts
const modules = await printer.getVersion();
// [{ name: "ota", sw_ver: "01.08.00.00", ... }, { name: "ams/0", ... }]
```

`connect()` requests this in the background, so `printer.firmware` is usually filled in shortly after connecting.

## Without a connection

`parseStatus(raw, model)` and `mergeReport(previous, patch)` are exported, so you can build the same status object from reports you collected another way, such as from a recording or a different MQTT client.
