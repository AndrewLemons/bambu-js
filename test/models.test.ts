import { describe, expect, it } from "vitest";
import {
	findModel,
	isPrinterModel,
	modelFromSerial,
	models,
	resolveModel,
	supportedModels,
} from "../src/models";

describe("models", () => {
	it("lists every model with a matching id", () => {
		expect(supportedModels).toHaveLength(14);
		for (const id of supportedModels) expect(models[id].id).toBe(id);
	});

	it("finds models by id, code, and name", () => {
		expect(findModel("P1S")?.id).toBe("P1S");
		expect(findModel("C12")?.id).toBe("P1S");
		expect(findModel("BL-P001")?.id).toBe("X1C");
		expect(findModel("3DPrinter-X1-Carbon")?.id).toBe("X1C");
		expect(findModel("a1 mini")?.id).toBe("A1_MINI");
		expect(findModel("O1D")?.id).toBe("H2D");
		expect(findModel("nope")).toBeUndefined();
	});

	it("guesses the model from the serial prefix", () => {
		expect(modelFromSerial("01P00A000000000")?.id).toBe("P1S");
		expect(modelFromSerial("00M09A000000000")?.id).toBe("X1C");
		expect(modelFromSerial("0309DA000000000")?.id).toBe("A1_MINI");
		expect(modelFromSerial("zzz")).toBeUndefined();
	});

	it("resolves an explicit model before the serial", () => {
		expect(resolveModel("H2S", "01P00A000000000").id).toBe("H2S");
		expect(resolveModel(undefined, "01P00A000000000").id).toBe("P1S");
	});

	it("explains how to fix an unknown model", () => {
		expect(() => resolveModel(undefined, "ZZZ0000")).toThrow(
			/Pass the `model` option/,
		);
		expect(() => resolveModel("P9X", "01P")).toThrowError(
			expect.objectContaining({ code: "UNKNOWN_MODEL" }),
		);
	});

	it("narrows model ids", () => {
		expect(isPrinterModel("X1E")).toBe(true);
		expect(isPrinterModel("x1e")).toBe(false);
		expect(isPrinterModel(42)).toBe(false);
	});
});
