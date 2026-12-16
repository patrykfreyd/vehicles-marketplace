import type { Prisma } from '@prisma/client';

export const PERSONALIZATION_VERSION = 'weighted-v1';
export const PERSONALIZATION_MIN_INTERACTIONS = 5;
export const PERSONALIZATION_LOOKBACK_DAYS = 90;

// Keep training and ranking on the same canonical catalogue and listing fields.
export const personalizationListingSelect = {
  id: true,
  sellerId: true,
  pricePence: true,
  latitude: true,
  longitude: true,
  vehicle: {
    select: {
      firstRegisteredAt: true,
      mileageMiles: true,
      colourFamily: true,
      manufacturerColourId: true,
      equipment: { select: { equipmentId: true } },
      modifications: { select: { category: true } },
      derivative: {
        select: {
          id: true,
          generationId: true,
          generation: { select: { modelId: true, model: { select: { makeId: true } } } },
          bodyStyle: true,
          fuel: true,
          transmissions: true,
          drivetrain: true,
          engineFamily: true,
          configuration: true,
          aspiration: true,
          engineCapacityCc: true,
          powerBhp: true,
          torqueNm: true,
          zeroToSixtyTwoSeconds: true,
          specialEdition: true,
          seats: true,
          doors: true,
        },
      },
    },
  },
} satisfies Prisma.ListingSelect;

export type PersonalizationListing = Prisma.ListingGetPayload<{
  select: typeof personalizationListingSelect;
}>;
export type InterestWeights = {
  interactions: number;
  makes: Record<string, number>;
  models: Record<string, number>;
  generations: Record<string, number>;
  derivatives: Record<string, number>;
  attributes: Record<string, number>;
};

// Numeric bands retain a partial match across their boundaries. The variable
// price bands keep a £5k difference meaningful on a £15k car and minor at £100k.
const bands = {
  price: [5000, 10000, 15000, 20000, 30000, 40000, 50000, 65000, 80000, 100000, 150000, 250000],
  mileage: [5000, 15000, 30000, 50000, 75000, 100000, 150000],
  year: [1990, 2000, 2005, 2010, 2015, 2018, 2021, 2024, 2027, 2030, 2033],
  power: [100, 150, 200, 250, 300, 350, 400, 450, 500, 600, 750, 1000],
  torque: [150, 250, 350, 450, 550, 650, 800, 1000],
  capacity: [1000, 1500, 2000, 2500, 3000, 4000, 5000, 6000],
  acceleration: [3, 4, 5, 6, 8, 10, 13],
  distance: [10, 25, 50, 100, 200, 400],
} as const;

export function listingInterests(listing: PersonalizationListing, distanceMiles?: number) {
  const { vehicle } = listing;
  const { derivative } = vehicle;
  const categorical = (group: string, ...values: (string | number | null | undefined)[]) =>
    [...new Set(values)].flatMap((value) => (value == null ? [] : [`${group}:${value}`]));
  const range = (group: keyof typeof bands, value: number | null | undefined) => {
    if (value == null) return [];
    const index = bands[group].findIndex((edge) => value < edge);
    return [`${group}:${index === -1 ? bands[group].length : index}`];
  };
  return {
    make: derivative?.generation.model.makeId,
    model: derivative?.generation.modelId,
    generation: derivative?.generationId,
    derivative: derivative?.id,
    attributes: [
      ...categorical('body', derivative?.bodyStyle),
      ...categorical('fuel', derivative?.fuel),
      ...categorical('transmission', ...(derivative?.transmissions ?? [])),
      ...categorical('drivetrain', derivative?.drivetrain),
      ...categorical('engine', derivative?.engineFamily?.trim().toLowerCase() || undefined),
      ...categorical('configuration', derivative?.configuration),
      ...categorical('aspiration', derivative?.aspiration),
      ...categorical('seats', derivative?.seats),
      ...categorical('doors', derivative?.doors),
      ...categorical('edition', derivative?.specialEdition ? 'special' : undefined),
      ...categorical('colour', vehicle.colourFamily),
      ...categorical('paint', vehicle.manufacturerColourId),
      ...categorical('equipment', ...vehicle.equipment.map(({ equipmentId }) => equipmentId)),
      ...categorical('modification', ...vehicle.modifications.map(({ category }) => category)),
      ...range('price', listing.pricePence / 100),
      ...range('mileage', vehicle.mileageMiles),
      ...range('year', vehicle.firstRegisteredAt?.getUTCFullYear()),
      ...range('power', derivative?.powerBhp),
      ...range('torque', derivative?.torqueNm),
      ...range('capacity', derivative?.engineCapacityCc),
      ...range('acceleration', derivative?.zeroToSixtyTwoSeconds),
      ...range('distance', distanceMiles),
    ],
  };
}

// Related specs share a capped contribution within each group, so a derivative
// with several transmissions or a long equipment list cannot win by count.
const attributeWeights: Record<string, number> = {
  price: 12,
  body: 11,
  transmission: 11,
  drivetrain: 9,
  power: 9,
  fuel: 8,
  equipment: 8,
  engine: 6,
  colour: 5,
  mileage: 5,
  year: 5,
  acceleration: 4,
  paint: 3,
  distance: 3,
  aspiration: 3,
  configuration: 3,
  modification: 3,
  torque: 2,
  capacity: 2,
  seats: 2,
  doors: 2,
  edition: 2,
};

export function scoreInterests(
  weights: InterestWeights,
  { make, model, generation, derivative, attributes }: ReturnType<typeof listingInterests>,
) {
  const groups = new Map<string, number>();
  for (const key of attributes) {
    const separator = key.indexOf(':');
    const group = key.slice(0, separator);
    let match = weights.attributes[key] ?? 0;
    if (Object.hasOwn(bands, group)) {
      const bucket = Number(key.slice(separator + 1));
      match = Math.max(
        match,
        0.45 * (weights.attributes[`${group}:${bucket - 1}`] ?? 0),
        0.45 * (weights.attributes[`${group}:${bucket + 1}`] ?? 0),
      );
    }
    groups.set(group, Math.max(groups.get(group) ?? 0, match));
  }
  const specScore = [...groups].reduce(
    (total, [group, match]) => total + (attributeWeights[group] ?? 0) * match,
    0,
  );
  return (
    specScore +
    (make ? 12 * (weights.makes[make] ?? 0) : 0) +
    (model ? 52 * (weights.models[model] ?? 0) : 0) +
    (generation ? 25 * (weights.generations[generation] ?? 0) : 0) +
    (derivative ? 20 * (weights.derivatives[derivative] ?? 0) : 0)
  );
}
