---
title: Printing
---

# Printing

## What the printer can print

Printers run sliced 3MF files. You get one from Bambu Studio or OrcaSlicer with "Export plate sliced file" or "Export all sliced files", and it contains the G-code for each plate. An unsliced project or a plain STL won't print.

## Upload and print

```ts
await printer.uploadAndPrint("./benchy.3mf");
```

This uploads the file to the root of the printer's storage and starts plate 1. Most options from the next section work here too, along with `onProgress` for the upload:

```ts
await printer.uploadAndPrint("./plates.3mf", {
	file: "/jobs/plates.3mf", // where to put it on the printer
	plate: 2,
	onProgress: ({ bytes, total }) => console.log(`${bytes}/${total}`),
});
```

You can also upload a `Buffer` or a readable stream; then `file` is required.

## Print a file already on the printer

```ts
await printer.print({ file: "/jobs/plates.3mf", plate: 2 });
```

| Option                 | Default      | Meaning                                                                        |
| ---------------------- | ------------ | ------------------------------------------------------------------------------ |
| `file`                 |              | Path on the printer's storage                                                  |
| `plate`                | `1`          | Which plate in the 3MF                                                         |
| `name`                 | file name    | Job name shown on the printer                                                  |
| `amsMapping`           |              | Tray to use for each filament (see below)                                      |
| `useAms`               | AMS attached | Feed from the AMS rather than the external spool                               |
| `bedType`              | `"auto"`     | `cool_plate`, `supertack_plate`, `eng_plate`, `hot_plate`, or `textured_plate` |
| `bedLeveling`          | `true`       | Auto bed leveling before the print                                            |
| `flowCalibration`      | `true`       | Flow dynamics calibration                                                      |
| `vibrationCalibration` | `true`       | Vibration compensation                                                         |
| `layerInspect`         | `true`       | First-layer inspection, on models with lidar or AI cameras                     |
| `timelapse`            | `false`      | Record a timelapse                                                             |
| `md5`                  |              | MD5 of the plate's G-code, if your firmware wants it                           |
| `extra`                |              | Extra fields added to the command as-is                                        |

`print()` resolves once the command is sent. The printer takes a moment to accept it and can spend a minute or more heating and leveling, so wait for the state if you need to know it started:

```ts
await printer.print({ file: "/jobs/plates.3mf" });
await printer.waitFor((s) => s.state === "preparing" || s.state === "printing", { timeout: 60_000 });
```

## AMS mapping

The slicer numbers filaments 1, 2, 3... in the order they appear in the project. `amsMapping` says which tray feeds each one: `amsMapping[0]` is the tray for filament 1, and so on. Use `-1` for filaments the plate doesn't use.

```ts
// Filament 1 from AMS 1 slot 1, filament 2 from AMS 1 slot 3,
// filament 3 unused on this plate, filament 4 from the second AMS's first slot.
await printer.print({
	file: "/jobs/multicolor.3mf",
	amsMapping: [0, 2, -1, 4],
});
```

Tray ids are the same ones `status.ams` reports: `unit * 4 + slot` for regular AMS units, the unit id (128 and up) for an AMS HT, and 254 or 255 for an external spool. To match by color or material, look up trays in the status:

```ts
const trays = printer.status.ams.units.flatMap((unit) => unit.trays);
const black = trays.find((t) => t.material === "PLA" && t.color?.startsWith("#000000"));
if (black) {
	await printer.print({ file: "/jobs/part.3mf", amsMapping: [black.id] });
}
```

Dual-nozzle and newer printers (H2D, H2C, X2D, P2S, A2L) also expect a second mapping format. bambu-js builds it from `amsMapping`.

Without `amsMapping`, the printer uses its own default assignment. `useAms` defaults to `true` when an AMS is attached. Set it to `false` to print from the external spool.

## Controlling a print

```ts
await printer.pause();
await printer.resume();
await printer.stop(); // the printer reports "failed" afterwards

await printer.setSpeed("silent"); // "silent", "standard", "sport", or "ludicrous"
await printer.skipObjects([3, 7]); // object ids from the slicer
```

These commands resolve once the printer has received them. They don't wait for the printer to act. To confirm, wait for the state:

```ts
await printer.pause();
await printer.waitFor((s) => s.state === "paused", { timeout: 15_000 });
```

## Temperatures, fans, lights, and G-code

```ts
await printer.setNozzleTemperature(220);
await printer.setBedTemperature(60);
await printer.setFan("partCooling", 100); // also "auxiliary" and "chamber"
await printer.setLight("chamber_light", true);
await printer.setLight("work_light", "flashing", { onTime: 300, offTime: 300, loops: 5 });
await printer.home();
await printer.sendGcode(["G91", "G1 Z10 F600", "G90"]);
```

bambu-js sets temperatures and fans by sending G-code, and firmware from 2025 onward only accepts G-code with Developer Mode on.

## Filament

```ts
await printer.loadFilament(2); // feed tray 2 into the nozzle
await printer.unloadFilament();

// Tell the printer what's in a tray, like editing the slot on the touchscreen
await printer.setTrayFilament(
	{ unit: 0, slot: 1 },
	{ material: "PETG", color: "#1E90FF", minTemperature: 230, maxTemperature: 260 },
);
await printer.setTrayFilament("external", {
	material: "TPU",
	color: "000000",
	minTemperature: 210,
	maxTemperature: 240,
});
```

`setTrayFilament` waits for the printer to accept the change and throws a `CommandError` if it refuses, which happens while a print is running.

## Anything else

The `commands` export builds the raw payload for every command above. To send something bambu-js doesn't wrap, write the payload yourself and send it with `publish` (fire and forget) or `request` (wait for the printer's reply):

```ts
import { commands } from "bambu-js";

await printer.publish(commands.gcode("M400"));

const reply = await printer.request({
	xcam: {
		command: "xcam_control_set",
		module_name: "first_layer_inspector",
		control: true,
		print_halt: true,
	},
});
```

Both add the `sequence_id` for you. `request` matches the reply by section, command, and sequence id, and throws a `CommandError` if the reply's `result` isn't `"success"`. Some firmware doesn't reply to every command, so for anything that changes the printer's state, `publish` followed by `waitFor` is more reliable.
