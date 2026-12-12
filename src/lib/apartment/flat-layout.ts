export const flatSeriesDetails = {
  "01": { bedroomCount: 2, defaultAreaSqFt: 1200 },
  "02": { bedroomCount: 3, defaultAreaSqFt: 1440 },
  "03": { bedroomCount: 3, defaultAreaSqFt: 1500 },
  "04": { bedroomCount: 2, defaultAreaSqFt: 1200 },
} as const;

export function getFlatSeriesDetails(flatNumber: string) {
  return flatSeriesDetails[flatNumber.slice(-2) as keyof typeof flatSeriesDetails] ?? null;
}

export const apartmentFlats = [5, 4, 3, 2, 1].flatMap(floor =>
  [1, 2, 3, 4].map(number => ({ number: `${floor}0${number}`, floor })),
);

export function missingStandardApartmentFlats(existingFlatNumbers: Iterable<string>) {
  const existing = new Set(existingFlatNumbers);
  return apartmentFlats
    .filter(flat => !existing.has(flat.number))
    .map(flat => {
      const details = getFlatSeriesDetails(flat.number);
      if (!details) throw new Error(`No default area is configured for flat ${flat.number}.`);
      return {
        flatNumber: flat.number,
        floorNumber: flat.floor,
        areaSqFt: details.defaultAreaSqFt,
      };
    });
}
