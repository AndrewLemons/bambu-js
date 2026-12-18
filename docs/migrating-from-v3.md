---
title: Migrating from v3
---

# Migrating from v3

v4 replaces the three controllers with one `BambuPrinter` that handles status, commands, files, and the camera. Most code gets shorter, because you no longer build command payloads or merge status updates yourself.

## Creating and connecting

```ts
// v3
const printer = PrinterController.create({
	model: "P1S",
	host,
	accessCode,
	serial,
	options: {
		connectionTimeout: 10000,
		autoReconnect: true,
		reconnectDelay: 5000,
	},
});
const files = FileController.create({ host, accessCode });
const camera = CameraController.create({ model: "P1S", host, accessCode });

// v4
const printer = new BambuPrinter({
	host,
	accessCode,
	serial,
	// model is optional when the serial number identifies it
	connectTimeout: 10000,
	reconnect: { delay: 5000 }, // reconnecting is now on by default
});
// printer.files and printer.camera come with it
```

`connect()` now waits for the printer's first full report, so state is available as soon as it resolves.

## Status

In v3, the `report` event delivered each raw message, and on P1 and A1 printers you had to merge partial updates yourself. Here's the v4 equivalent of each:

| v3                                                           | v4                                                                       |
| ------------------------------------------------------------ | ------------------------------------------------------------------------ |
| `printer.on("report", ({ print }) => ...)` with partial data | `printer.on("status", (status) => ...)` with the full, normalized status |
| Merging updates yourself                                     | `printer.raw` is always the merged raw state                             |
| `state.print.gcode_state === "RUNNING"`                      | `printer.status.state === "printing"`                                    |
| `state.print.mc_percent`                                     | `printer.status.job.progress`                                            |
| `state.print.nozzle_temper`                                  | `printer.status.nozzles[0].temperature.current`                          |
| Checking `gcode_state` changes                               | `printer.on("stateChange", (state, previous) => ...)`                    |

The `report` event still exists, but now it carries every message, including replies to commands.

## Commands

The per-model command modules are gone. Call methods on the printer:

| v3                                                                        | v4                                                                              |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `sendCommand(P1SCommands.pauseCommand())`                                 | `printer.pause()`                                                               |
| `sendCommand(P1SCommands.resumeCommand())`                                | `printer.resume()`                                                              |
| `sendCommand(P1SCommands.stopCommand())`                                  | `printer.stop()`                                                                |
| `printSpeedCommand("2")`                                                  | `printer.setSpeed("standard")`                                                  |
| `setLedCommand("chamber_light", "on")`                                    | `printer.setLight("chamber_light", true)`                                       |
| `gcodeLineCommand("G28")`                                                 | `printer.sendGcode("G28")`                                                      |
| `pushAllCommand()`                                                        | `printer.refresh()` (rarely needed now)                                         |
| `getVersionCommand()`                                                     | `await printer.getVersion()`                                                    |
| `printProjectCommand(path, "Metadata/plate_1.gcode", name, md5, options)` | `printer.print({ file: path, plate: 1, name, md5, ...options })`                |
| `sendCommand(payload)`                                                    | `printer.publish(payload)`, or `printer.request(payload)` to wait for the reply |

The options from `printProjectCommand` keep their names (`flowCalibration`, `layerInspect`, `vibrationCalibration`, `bedLeveling`, and `bedType`), except that `timelaspe` is now spelled `timelapse`. `print()` also picks the right file URL for each model, so the same code works on SD-card and USB-drive printers.

## Files

| v3                                  | v4                                                                                 |
| ----------------------------------- | ---------------------------------------------------------------------------------- |
| `await files.connect()`             | Not needed. It connects on first use                                               |
| `files.listDir(path)`               | `printer.files.list(path)`, which returns `{ name, path, type, size, modifiedAt }` |
| `files.uploadFile(local, remote)`   | `printer.files.upload(local, remote)`, which also takes a `Buffer` or stream       |
| `files.downloadFile(remote, local)` | `printer.files.downloadTo(remote, local)`, or `download(remote)` for a `Buffer`    |
| `files.deleteFile(path)`            | `printer.files.delete(path)`                                                       |
| `files.ensureDir(path)`             | `printer.files.mkdir(path)`                                                        |
| `files.on("progress", ...)`         | `upload(local, remote, { onProgress })`                                            |
| `await files.disconnect()`          | `printer.files.close()`, or let the idle timeout close it                          |

## Camera

| v3                                | v4                                                   |
| --------------------------------- | ---------------------------------------------------- |
| `camera.captureFrame()`           | `printer.camera.snapshot()`                          |
| `frame.imageData`                 | `frame.data`                                         |
| `frame.frameNumber`, `frame.size` | Removed. Use `frame.data.length` for the size        |
| Looping `captureFrame()`          | `for await (const frame of printer.camera.frames())` |

## Errors

The separate `Printer*Error`, `File*Error`, and `Camera*Error` classes are replaced by one `BambuError` with a `code`, plus a few subclasses for grouping:

| v3                                                                       | v4                                                   |
| ------------------------------------------------------------------------ | ---------------------------------------------------- |
| `PrinterConnectionError`                                                 | `ConnectionError` with code `CONNECTION_FAILED`      |
| `PrinterAuthenticationError`, `CameraAuthenticationError`                | code `AUTHENTICATION_FAILED`                         |
| `PrinterTimeoutError`, `FileTimeoutError`, `CameraTimeoutError`          | `TimeoutError` (code `TIMEOUT`)                      |
| `PrinterValidationError`, `FileValidationError`, `CameraValidationError` | code `INVALID_ARGUMENT`                              |
| `FileNotFoundError`                                                      | `FileTransferError` with code `FILE_NOT_FOUND`       |
| `FileUploadError`, `FileDownloadError`, `FileDeleteError`, ...           | `FileTransferError` with code `FILE_TRANSFER_FAILED` |

## HMS

`hmsErrors` and `getHmsErrorMessage(code)` became `describeHms(code)`, backed by Bambu Lab's full catalog. Active alerts are already decoded in `printer.status.hms`.

## Types

`P1SState`, `H2DState`, and the other per-model types are replaced by `PrintReport` for raw data (every field optional, covering all models) and `PrinterStatus` for the normalized view.
