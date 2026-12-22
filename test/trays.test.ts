import { describe, expect, it } from "vitest";
import { trayId, trayLocation } from "../src";
import { trayBit, unpackTray } from "../src/state/trays";

describe("tray ids", () => {
	it.each([
		[{ unit: 0, slot: 0 }, 0],
		[{ unit: 3, slot: 3 }, 15],
		[{ unit: 16, slot: 1 }, 25],
		[{ unit: 32, slot: 8 }, 36],
		[{ unit: 33, slot: 0 }, 37],
		[{ unit: 128, slot: 0 }, 128],
		[{ unit: 255, slot: 0 }, 255],
	])("converts %o to %i and back", (location, id) => {
		expect(trayId(location)).toBe(id);
		expect(trayLocation(id)).toEqual(location);
	});

	it("puts AMS HT units at bits 16 and up", () => {
		expect(trayBit({ unit: 129, slot: 0 })).toBe(17);
		expect(trayBit({ unit: 1, slot: 2 })).toBe(6);
	});

	it("unpacks the words firmware uses", () => {
		expect(unpackTray(0x0103)).toBe(7);
		expect(unpackTray(0xff00)).toBe(255);
		expect(unpackTray(0xffff)).toBeNull();
		expect(unpackTray(0xfeff)).toBeNull();
		expect(unpackTray(undefined)).toBeNull();
	});
});
