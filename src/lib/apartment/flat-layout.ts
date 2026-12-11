export const apartmentFlats = [5, 4, 3, 2, 1].flatMap(floor =>
  [1, 2, 3, 4].map(number => ({ number: `${floor}0${number}`, floor })),
);
