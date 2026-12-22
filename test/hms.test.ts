import { describe, expect, it } from "vitest";
import { models } from "../src";
import {
	decodeHms,
	describeHms,
	describePrintError,
	formatHmsCode,
	formatPrintError,
} from "../src/hms";

describe("HMS", () => {
	it("formats codes from attr and code", () => {
		expect(formatHmsCode(0x03000100, 0x00010003)).toBe("0300-0100-0001-0003");
		expect(formatHmsCode(0x0c000300, 0x0002000e)).toBe("0C00-0300-0002-000E");
	});

	it("looks up messages in any common format", () => {
		const message = describeHms("0300-0100-0001-0007");
		expect(message).toMatch(/heatbed/i);
		expect(describeHms("0300_0100_0001_0007")).toBe(message);
		expect(describeHms("0300010000010007")).toBe(message);
		expect(describeHms("FFFF-FFFF-FFFF-FFFF")).toBeUndefined();
	});

	it("decodes severity and module", () => {
		const alert = decodeHms({ attr: 0x03000100, code: 0x00010007 });
		expect(alert).toMatchObject({
			code: "0300-0100-0001-0007",
			severity: "fatal",
			module: "0300",
			raw: { attr: 0x03000100, code: 0x00010007 },
		});
		expect(alert.message).toBeTypeOf("string");
		expect(decodeHms({ attr: 0x05000200, code: 0x00030001 }).severity).toBe(
			"common",
		);
		expect(decodeHms({ attr: 0x05000200, code: 0x00090001 }).severity).toBe(
			"unknown",
		);
	});

	it("names the component and links to the troubleshooting page", () => {
		const entry = { attr: 0x07000100, code: 0x00010001 };
		expect(decodeHms(entry).component).toBe("ams");
		expect(decodeHms({ ...entry, attr: 0x7f000100 }).component).toBe("unknown");
		expect(decodeHms(entry).url).toBe(
			"https://e.bambulab.com/index.php?e=0700010000010001&s=device_hms&lang=en",
		);
		expect(decodeHms(entry, models.P1S).url).toContain("&d=01P&");
	});

	it("formats and describes print errors", () => {
		expect(formatPrintError(0)).toBeUndefined();
		expect(formatPrintError(0x07038012)).toBe("0703-8012");
		expect(describePrintError("0703-8012")).toMatch(/AMS mapping/);
		expect(describePrintError(0x07038012)).toMatch(/AMS mapping/);
	});
});
