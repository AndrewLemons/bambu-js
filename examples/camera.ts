/**
 * Saves a camera snapshot to snapshot.jpg.
 *
 * X1, H2, P2S, and X2D printers need ffmpeg installed and "LAN Mode Liveview"
 * switched on in the printer's settings.
 *
 *   pnpm tsx examples/camera.ts
 */
import { writeFile } from "node:fs/promises";
import { BambuPrinter } from "bambu-js";
import { options } from "./env";

const printer = new BambuPrinter(options);
const frame = await printer.camera.snapshot();
await writeFile("snapshot.jpg", frame.data);
console.log(`Saved snapshot.jpg (${frame.data.length} bytes)`);
