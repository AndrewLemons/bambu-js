---
title: Troubleshooting
---

# Troubleshooting

Every error bambu-js throws is a `BambuError`, or a subclass of it, with a `code`. This table lists each code, its usual cause, and what to try.

| Code                    | Usual cause                                                   | What to try                                                                                                                                              |
| ----------------------- | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `INVALID_ARGUMENT`      | A required option is missing or out of range                  | The message says which one                                                                                                                               |
| `NOT_SUPPORTED`         | This model or firmware doesn't have the feature               | `printer.model` and `status.settings` show what it has                                                                                                   |
| `UNKNOWN_MODEL`         | The model can't be told from the serial number                | Pass `model`. The message lists valid values                                                                                                             |
| `CONNECTION_FAILED`     | The printer isn't reachable                                   | Check the IP, that the printer is on, and that your computer is on the same network                                                                      |
| `AUTHENTICATION_FAILED` | Wrong access code                                             | Re-read it from the printer. It changes when you toggle LAN mode, and sometimes after firmware updates. Use `setAccessCode()` to update a running client |
| `TIMEOUT`               | Connected, but the printer didn't answer in time              | See [Connects but nothing happens](#connects-but-nothing-happens)                                                                                        |
| `NOT_CONNECTED`         | A command was sent before `connect()` or after `disconnect()` | Call `connect()` first, and listen for `disconnect`                                                                                                      |
| `COMMAND_FAILED`        | The printer rejected a `request()`                            | `error.response` has its full reply. Often it's busy printing                                                                                            |
| `FILE_NOT_FOUND`        | The path doesn't exist on the printer                         | `files.list()` the parent directory to check                                                                                                             |
| `FILE_TRANSFER_FAILED`  | An FTPS operation failed, including a full storage device     | Check the storage is inserted and has space (`status.storageMounted`)                                                                                    |
| `CAMERA_FAILED`         | The camera sent bad data or stopped                           | Retry. On a P1, make sure nothing else is streaming the camera                                                                                           |
| `LIVEVIEW_DISABLED`     | LAN Mode Liveview is off                                      | Turn it on at the printer (RTSP models only)                                                                                                             |
| `FFMPEG_NOT_FOUND`      | ffmpeg isn't installed, or isn't on the PATH                  | Install ffmpeg, or pass `camera: { ffmpegPath }`                                                                                                         |

Operations you cancel with an `AbortSignal` reject with the signal's reason, not a `BambuError`.

Subclasses let you catch groups of errors: `ConnectionError`, `TimeoutError`, `CommandError`, `FileTransferError`, and `CameraError`. The underlying error, when there is one, is on `error.cause`.

## Commands do nothing

Status works, but `pause()`, `print()`, or `sendGcode()` have no effect. The printer accepts the message but ignores it, so there's no error.

The cause is almost always the authorization check in firmware from 2025 onward. Check `status.developerMode`: if it's `false`, turn on **LAN Only Mode**, then **Developer Mode**, on the printer. Cloud-mode printers on that firmware don't accept commands from third-party software at all.

If Developer Mode is already on, check that the command makes sense in the printer's current state. You can't pause an idle printer or start a print while another is running. Using `request()` instead of `publish()` sometimes surfaces the printer's reason, when the firmware sends one.

## Connects but nothing happens

`connect()` times out after the TLS connection succeeds, or status never changes:

- Make sure the serial number is right. bambu-js listens for reports addressed to that serial, so a typo usually looks like silence rather than an error.
- P1 and A1 printers allow only a few connections. Close Bambu Studio, OrcaSlicer, Home Assistant, or other scripts that are connected, and try again.

## Connection keeps dropping

Each `BambuPrinter` holds one MQTT connection. Creating a new `BambuPrinter` for every request, without disconnecting the old ones, runs out the printer's connection slots quickly. Create one per printer and reuse it.

Weak Wi-Fi shows up as `status.wifiSignal` below about -70 dBm.

## The print doesn't start

- The file has to be a sliced 3MF. A project saved without slicing has no G-code to run.
- `plate` has to be a plate that was sliced. "Export plate sliced file" includes only the current plate, and it's numbered by its position in the project, which may not be 1.
- Check `status.printError` and `status.hms` afterwards. The printer often reports the reason there.
- If `amsMapping` points at an empty tray, the printer stops and waits. `status.ams` shows which trays are loaded.

## Camera problems

- RTSP models (X1, H2, P2S, X2D) need LAN Mode Liveview switched on and ffmpeg installed.
- On P1 and A1 printers, only one camera connection works at a time. If Bambu Studio's camera view is open, close it.
- `AUTHENTICATION_FAILED` from the camera means the access code is wrong, the same as for MQTT.

## Getting more detail

Listen to the `report` event to see every raw message from the printer:

```ts
printer.on("report", (message) => console.dir(message, { depth: null }));
```

A few of these messages are the most useful thing you can attach to a bug report. Remove your serial number first.
