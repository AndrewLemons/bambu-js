---
title: Files and camera
---

# Files and camera

## Files

`printer.files` reads and writes the printer's SD card (A1, P1, X1) or USB drive (H2, P2S) over FTPS. It doesn't need the MQTT connection, so you can use it without calling `connect()`.

```ts
const entries = await printer.files.list("/");
for (const entry of entries) {
	console.log(entry.type, entry.path, entry.size, entry.modifiedAt);
}

await printer.files.upload("./part.3mf", "/jobs/part.3mf"); // path, Buffer, or stream
const data = await printer.files.download("/jobs/part.3mf"); // Buffer
await printer.files.downloadTo("/timelapse/video.mp4", "./video.mp4");
await printer.files.rename("/jobs/part.3mf", "/jobs/old.3mf");
await printer.files.delete("/jobs/old.3mf");
await printer.files.mkdir("/jobs/archive");
await printer.files.deleteDirectory("/jobs/archive");
await printer.files.exists("/jobs/part.3mf"); // boolean
```

Uploads create missing parent directories. Paths are relative to the storage root, with or without a leading slash.

Directories the printer uses:

| Path         | Contents                                                    |
| ------------ | ----------------------------------------------------------- |
| `/`          | Files sent from the slicer                                  |
| `/cache`     | Jobs sent from the cloud or Bambu Handy                     |
| `/timelapse` | Timelapse videos, with thumbnails in `/timelapse/thumbnail` |

The printer never cleans up after itself, so storage fills up over time. Don't delete the file of a print that's running.

### Progress

```ts
await printer.files.upload("./big.3mf", "/big.3mf", {
	onProgress: ({ bytes, total }) => {
		console.log(`${Math.round((bytes / (total ?? bytes)) * 100)}%`);
	},
});
```

`total` is known for file paths and buffers, but not for streams. Transfers to A1 and P1 printers are slow, often well under 1 MB/s.

### Connection handling

Printers allow only a few connections, so the client connects on first use, runs one operation at a time, and disconnects after 30 seconds without activity. Calls made while another is running wait their turn. Change that with the `idleTimeout` option, or call `printer.files.close()` yourself.

You can also use the client on its own:

```ts
import { FileClient } from "bambu-js";

const files = new FileClient({ host: "192.168.1.50", accessCode: "12345678" });
await files.list("/");
await files.close();
```

## Camera

```ts
const frame = await printer.camera.snapshot();
await writeFile("snapshot.jpg", frame.data); // frame.data is a JPEG
```

Like files, the camera has its own connection and works without `connect()`.

### Streaming

`frames()` returns an async iterator that keeps the connection open between frames:

```ts
for await (const frame of printer.camera.frames({ fps: 5 })) {
	socket.send(frame.data);
	if (viewers === 0) break; // closes the stream
}
```

### Settings

```ts
await printer.setCameraResolution("1080p");
await printer.setRecording(true); // record video of prints
await printer.setTimelapse(true); // for the current print
await printer.switchCamera("birdseye"); // on models with several cameras
```

These go through the printer, so they need `connect()`. `status.camera` has the current values.

### Stopping a stream

Breaking out of the loop closes the connection. To stop it from elsewhere, pass an `AbortSignal`:

```ts
const controller = new AbortController();
setTimeout(() => controller.abort(), 60_000);
for await (const frame of printer.camera.frames({ signal: controller.signal })) {
	// ...
}
```

### Two kinds of camera

**A1, A1 mini, A2L, P1P, P1S** serve JPEG frames on port 6000. Nothing extra is needed. The frame rate is fixed by the printer, and `fps` is ignored. The first frame can be an old buffered one, so pass `{ skip: 1 }` to `snapshot()` when you need a current image.

**X1, X1C, X1E, X2D, P2S, P3C, H2S, H2D, H2D Pro, H2C, H3C** stream RTSP on port 322. bambu-js runs [ffmpeg](https://ffmpeg.org/download.html) to read it, so ffmpeg has to be on your PATH (or pass `camera: { ffmpegPath }`). "LAN Mode Liveview" must be switched on at the printer. If the printer has reported that it's off, `snapshot()` fails straight away with `LIVEVIEW_DISABLED` instead of waiting for ffmpeg. Each `frames()` call starts its own ffmpeg process, so share one stream among viewers rather than opening one per viewer.

Streaming the camera keeps a P1's CPU busy. A snapshot every few seconds is fine, but a stream left open for hours can slow the printer down.

| Option                | Default     | Meaning                          |
| --------------------- | ----------- | -------------------------------- |
| `camera.timeout`      | `10000`     | Milliseconds to wait for a frame |
| `camera.ffmpegPath`   | `"ffmpeg"`  | ffmpeg binary, for RTSP cameras  |
| `camera.maxFrameSize` | 4 MiB       | Largest frame accepted           |
| `camera.port`         | 6000 or 322 | Override the camera port         |
