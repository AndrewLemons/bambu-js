---
title: Getting started
---

# Getting started

## Printer settings

bambu-js connects to the printer directly over your network, the same way Bambu Studio does when it sends a print over LAN. Three settings on the printer affect it.

**LAN Only Mode.** Settings › Network on most models. This turns off the cloud connection and shows the access code. You can also connect while the printer is in cloud mode, but firmware from 2025 onward refuses most commands from third-party software unless both of the next two settings are on.

**Developer Mode.** It appears once LAN Only Mode is on. It lets third-party software send commands such as pause, print, and G-code. Without it, status still works but commands are silently ignored.

**LAN Mode Liveview.** X1, H2, P2S, and X2D printers stream their camera over RTSP only when this is on (Settings › General on H-series printers). It's off by default. A1 and P1 printers don't need it.

Write down the printer's **IP address**, **access code**, and **serial number** (Settings › Device). Giving the printer a fixed IP in your router saves you from chasing a changing address.

## First connection

```ts
import { BambuPrinter } from "bambu-js";

const printer = new BambuPrinter({
	host: "192.168.1.50",
	serial: "01P00A000000000",
	accessCode: "12345678",
});

await printer.connect();
console.log(`${printer.model.name}: ${printer.status.state}`);
```

`connect()` resolves after the printer has sent its first full report, so `printer.status` is complete straight away. It rejects with a `BambuError` if the printer can't be reached (`CONNECTION_FAILED`), rejects the access code (`AUTHENTICATION_FAILED`), or doesn't answer in time (`TIMEOUT`).

When you're done, call `await printer.disconnect()`. With `await using`, that happens automatically at the end of the block:

```ts
{
	await using printer = new BambuPrinter(options);
	await printer.connect();
	// ...
} // disconnected here
```

## Choosing the model

The model affects how bambu-js builds commands (file URLs differ between models), which camera protocol it uses, and how it reads status. It's worked out from the serial number. If that fails, for example on a model newer than your version of bambu-js, pass the closest one:

```ts
new BambuPrinter({ host, serial, accessCode, model: "H2S" });
```

The constructor throws `UNKNOWN_MODEL` with a list of valid values if it can't tell. `printer.model` has the details:

```ts
printer.model.name; // "H2S"
printer.model.nozzles; // 1
printer.model.camera; // "rtsp"
printer.model.buildVolume; // [340, 320, 340]
printer.model.maxTemperatures; // { nozzle: 350, bed: 120, chamber: 65 }
```

The `models` export has the same information for every supported model.

## Connection options

| Option           | Default     | Meaning                                                                                |
| ---------------- | ----------- | -------------------------------------------------------------------------------------- |
| `model`          | from serial | Printer model, e.g. `"P1S"` or `"H2D_PRO"`                                             |
| `connectTimeout` | `10000`     | Milliseconds to wait for the connection and first report                               |
| `commandTimeout` | `10000`     | Milliseconds `request()` waits for a reply                                             |
| `reconnect`      | `true`      | Reconnect after drops. `false` to disable, `{ delay }` to change the 5-second interval |
| `files`          |             | `{ port, timeout, idleTimeout }` for the FTPS client                                   |
| `camera`         |             | `{ port, timeout, maxFrameSize, ffmpegPath }` for the camera                           |

## Staying connected

If the connection drops, the printer emits `disconnect` once, then `reconnecting` before each attempt (and an `error` for each one that fails), then `connect` once it's back. Status keeps its last values in the meantime, and commands sent while it's down fail with `NOT_CONNECTED` rather than being queued. A rejected access code isn't retried. You get `close` instead. If the code changed on the printer, update it without recreating anything:

```ts
await printer.setAccessCode("87654321");
```

Background problems, such as a failed reconnect, arrive as `error` events. A plain `EventEmitter` throws when it emits `error` with no listener. `BambuPrinter` doesn't, so a dropped connection won't crash your process.

P1 and A1 printers handle only a few connections at once. If Bambu Studio, Home Assistant, and your script are all connected, one of them may get dropped. Each `BambuPrinter` uses one MQTT connection, plus an FTPS connection that closes after 30 seconds of inactivity.
