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
s.job.plate; // 1
s.job.trays; // [0, null, 5]: the tray feeding each of the slicer's filaments
s.job.source; // "cloud" or "local"
s.stageQueue; // every stage of the job

s.nozzles; // one entry per nozzle
s.nozzles[0].temperature; // { current: 219, target: 220 }
s.bed; // { current: 60, target: 60 }
s.chamberTemperature; // on models with a chamber sensor, otherwise null
s.chamberTarget; // on models with a chamber heater, otherwise null

s.fans; // { partCooling: 100, auxiliary: 0, chamber: 30, heatbreak: 100, ... } in percent
s.airDuct; // { mode: "cooling", availableModes: ["cooling", "heating"] }
s.doorOpen; // on models with a door sensor, otherwise null
s.homed; // { x: true, y: true, z: true }
s.speed; // { level: "standard", percent: 100 }
s.lights; // { chamber_light: "on" }
s.wifiSignal; // -52 (dBm)
s.network; // { ip: "192.168.1.50", wired: false }
s.storageMounted; // whether the SD card or USB drive is in
s.storage; // { state: "ready", totalBytes, freeBytes }
s.camera; // { liveview, recording, timelapse, resolution, active, available }
s.firmware; // { updateAvailable: true, newVersion: "01.09.00.00", updating, progress }
s.developerMode; // false means the printer ignores most commands
```

`state` is a simplified version of the printer's `gcode_state`. `preparing` covers heating, leveling, and calibration before the first layer. During that phase the printer keeps reporting the previous job's progress, so `job.progress` is held at 0 and the layer and time fields are `null` until printing starts. `gcodeState` keeps the raw value if you need it.

### Nozzles

Single-nozzle printers report one entry with id 0. On the H2D, H2D Pro, and H2C, id 0 is the right nozzle and id 1 the left. On the X2D, id 0 is the auxiliary nozzle and id 1 the main one.

```ts
for (const nozzle of printer.status.nozzles) {
	console.log(nozzle.id, nozzle.temperature.current, nozzle.diameter, nozzle.material);
}

const nozzle = printer.status.nozzles.find((n) => n.active);
nozzle.tray; // id of the tray loaded into it, or null
nozzle.filamentDetected; // whether the extruder's sensor sees filament
```

On printers with a hotend rack (H2C, H3C, and P3C), `status.rack` lists the hotends in it, with their size, the filament they last printed, and how much they've been used.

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
ams.activity; // "idle", "changing_filament", "purging", "reading_tag", ...
```

Tray ids are the numbers to use in commands: `unit * 4 + slot` for regular AMS units, the unit id (128 and up) for an AMS HT, and 254 or 255 for an external spool. The A2L (24-27), H3C (28-36), and P3C (37-43) have their own ranges, and the H3C and P3C have more external spools, numbered down from 255. `trayId()` and `trayLocation()` convert between ids and `{ unit, slot }`.

Colors are `#RRGGBBAA`, and `null` when the printer doesn't know the color. For Bambu Lab filament, `tray.colorName` has the name from the box, such as "Jade White". Spools with an RFID tag also report `remainingGrams`, `weight`, `drying` (the recommended temperature and time), and a `spoolId` that stays the same when you move the spool.

A tray can have a spool in it that the printer couldn't identify. Then `empty` is `false` and `material` is `null`.

#### Drying

`unit.drying` is `null` on units that can't dry. On the others:

```ts
unit.drying.active; // true
unit.drying.remainingMinutes; // 716
unit.drying.blockedBy; // e.g. ["insufficient_power"]: why it can't start now
```

The AMS built into the H3C and P3C has compartments with their own climate, listed in `unit.zones`.

### Alerts

`status.hms` lists the active HMS (Health Management System) alerts. These are the numbered warnings the printer shows on its screen:

```ts
for (const alert of printer.status.hms) {
	console.log(alert.code, alert.severity, alert.message);
	// "0300-0100-0001-0007" "fatal" "The heatbed temperature is abnormal; the sensor may have an open circuit."
}
```

`alert.component` says which part of the printer it's about (`"ams"`, `"toolhead"`, ...), and `alert.url` opens Bambu Lab's troubleshooting page for it.

The messages come from Bambu Lab's public catalog. A copy ships with the package, and a weekly job checks for updates. `status.printError` holds the separate print error code (`{ code: "0700-8012", message }`), if there is one. `describeHms(code)` and `describePrintError(code)` look up any code directly.

### Settings

`status.settings` has the options from the printer's own menus, such as `promptSound`, `autoRefill`, `doorOpenAction`, and the camera's detectors (`spaghettiDetection`, `nozzleClumpingDetection`, ...). A setting is `null` when the printer doesn't have it. Change them with [`updateSettings()`](printing.md#printer-settings).

## Raw reports

`printer.raw` is the printer's complete `print` report, merged from every update. P1 and A1 printers only send the fields that changed, and bambu-js merges each update into `raw`, so it always has every field. Use it for fields `status` doesn't cover:

```ts
printer.raw.queue_number; // position in the cloud print queue
printer.raw.lifecycle; // "product" on retail printers
```

The `ReportMessage` and `PrintReport` types describe the known fields. Every field is optional, because they vary by model and firmware.

## Events

```ts
printer.on("status", (status, previous) => {}); // after every report
printer.on("stateChange", (state, previous) => {}); // status.state changed
printer.on("alert", (alert) => {}); // a new HMS alert appeared
printer.on("printError", (error) => {}); // a new print error appeared
printer.on("report", (message) => {}); // every raw message, including command replies
printer.on("connect", () => {});
printer.on("disconnect", () => {}); // dropped; reconnecting if enabled
printer.on("reconnecting", () => {});
printer.on("close", () => {}); // closed for good
printer.on("error", (error) => {}); // background problems
```

`alert` and `printError` fire once, when the problem appears. Ones that were already active when you connected are in `status.hms` and `status.printError`.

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
