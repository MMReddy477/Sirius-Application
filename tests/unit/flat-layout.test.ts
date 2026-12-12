import { describe, expect, it } from "vitest";
import { apartmentFlats, missingStandardApartmentFlats } from "../../src/lib/apartment/flat-layout";

describe("standard apartment flat coverage", () => {
  it("fills all missing floors with the standard flat areas", () => {
    const missing = missingStandardApartmentFlats(["501", "502", "503", "504"]);

    expect(missing).toHaveLength(16);
    expect(new Set(missing.map(flat => flat.floorNumber))).toEqual(new Set([1, 2, 3, 4]));
    expect(missing.find(flat => flat.flatNumber === "101")).toEqual({
      flatNumber: "101",
      floorNumber: 1,
      areaSqFt: 1200,
    });
    expect(missing.find(flat => flat.flatNumber === "102")?.areaSqFt).toBe(1440);
    expect(missing.find(flat => flat.flatNumber === "103")?.areaSqFt).toBe(1500);
  });

  it("does not add placeholders when all standard flats are already stored", () => {
    expect(missingStandardApartmentFlats(apartmentFlats.map(flat => flat.number))).toEqual([]);
  });
});
