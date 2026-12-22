import { deflateRawSync } from "node:zlib";

/** Builds a small ZIP archive. With `zip64`, sizes go in the ZIP64 fields. */
export function makeZip(
	files: Record<string, string | Buffer>,
	{ zip64 = false, store = false } = {},
): Buffer {
	const parts: Buffer[] = [];
	const central: Buffer[] = [];
	let offset = 0;
	for (const [name, content] of Object.entries(files)) {
		const raw = Buffer.from(content);
		const data = store ? raw : deflateRawSync(raw);
		const nameBytes = Buffer.from(name);
		const local = Buffer.alloc(30);
		local.writeUInt32LE(0x04034b50, 0);
		local.writeUInt16LE(store ? 0 : 8, 8);
		local.writeUInt32LE(data.length, 18);
		local.writeUInt32LE(raw.length, 22);
		local.writeUInt16LE(nameBytes.length, 26);
		parts.push(local, nameBytes, data);

		const extra = Buffer.alloc(zip64 ? 28 : 0);
		if (zip64) {
			extra.writeUInt16LE(1, 0);
			extra.writeUInt16LE(24, 2);
			extra.writeBigUInt64LE(BigInt(raw.length), 4);
			extra.writeBigUInt64LE(BigInt(data.length), 12);
			extra.writeBigUInt64LE(BigInt(offset), 20);
		}
		const header = Buffer.alloc(46);
		header.writeUInt32LE(0x02014b50, 0);
		header.writeUInt16LE(store ? 0 : 8, 10);
		header.writeUInt32LE(zip64 ? 0xffffffff : data.length, 20);
		header.writeUInt32LE(zip64 ? 0xffffffff : raw.length, 24);
		header.writeUInt16LE(nameBytes.length, 28);
		header.writeUInt16LE(extra.length, 30);
		header.writeUInt32LE(zip64 ? 0xffffffff : offset, 42);
		central.push(header, nameBytes, extra);
		offset += local.length + nameBytes.length + data.length;
	}
	const directory = Buffer.concat(central);
	const count = Object.keys(files).length;
	const tail: Buffer[] = [];
	if (zip64) {
		const end64 = Buffer.alloc(56);
		end64.writeUInt32LE(0x06064b50, 0);
		end64.writeBigUInt64LE(BigInt(count), 32);
		end64.writeBigUInt64LE(BigInt(directory.length), 40);
		end64.writeBigUInt64LE(BigInt(offset), 48);
		const locator = Buffer.alloc(20);
		locator.writeUInt32LE(0x07064b50, 0);
		locator.writeBigUInt64LE(BigInt(offset + directory.length), 8);
		tail.push(end64, locator);
	}
	const end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0);
	end.writeUInt16LE(zip64 ? 0xffff : count, 10);
	end.writeUInt32LE(directory.length, 12);
	end.writeUInt32LE(zip64 ? 0xffffffff : offset, 16);
	return Buffer.concat([...parts, directory, ...tail, end]);
}

const SLICE_INFO = `<?xml version="1.0" encoding="UTF-8"?>
<config>
  <header><header_item key="X-BBL-Client-Version" value="02.06.00.51"/></header>
  <plate>
    <metadata key="index" value="2"/>
    <metadata key="printer_model_id" value="O1D"/>
    <metadata key="nozzle_diameters" value="0.4,0.6"/>
    <metadata key="prediction" value="2076"/>
    <metadata key="weight" value="11.22"/>
    <metadata key="support_used" value="false"/>
    <object identify_id="54" name="Cube &amp; &quot;co&quot; > 1" skipped="false" />
    <object identify_id="79" name="Hidden" skipped="true" />
    <filament id="1" tray_info_idx="GFA00" type="PLA" color="#FB02FF" used_m="3.52" used_g="10.67" />
    <filament id="3" tray_info_idx="" type="PETG" color="#46A8F9" used_m="0.18" used_g="0.55"/>
    <layer_filament_lists>
      <layer_filament_list filament_list="0" layer_ranges="3 122" />
    </layer_filament_lists>
  </plate>
</config>`;

/** The files of a small sliced project, laid out like the slicer does. */
export const PROJECT_FILES = {
	"Metadata/slice_info.config": SLICE_INFO,
	"Metadata/plate_2.json": '{"bed_type":"textured_plate"}',
	"Metadata/plate_2.png": Buffer.from("png"),
};
