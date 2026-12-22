import { describe, expect, it } from "vitest";
import { filamentColorName, filamentName } from "../src/filaments";

describe("filaments", () => {
	it("names presets", () => {
		expect(filamentName("GFA00")).toBe("Bambu PLA Basic");
		expect(filamentName("P8d19ba6")).toBeUndefined();
		expect(filamentName("constructor")).toBeUndefined();
	});

	it("names colors by value", () => {
		expect(filamentColorName("GFA00", "#FF6A13FF")).toBe("Orange");
		expect(filamentColorName("GFA00", ["ff6a13"])).toBe("Orange");
		expect(filamentColorName("GFA00", "#123456")).toBeUndefined();
		expect(filamentColorName("nope", "#FF6A13")).toBeUndefined();
	});

	it("falls back to the color code on the spool's tag", () => {
		expect(filamentColorName("GFA00", "#123456", "A00-A0")).toBe("Orange");
		expect(filamentColorName("GFA00", "#123456", "A00-A01")).toBe(
			"Pumpkin Orange",
		);
		// A tag for a different material says nothing about this one.
		expect(filamentColorName("GFA00", "#123456", "A01-A1")).toBeUndefined();
	});
});
