import type { CompareDeterministic, CompareVehicle } from '@vehicles-marketplace/validation';
import {
  money,
  priceAssessmentBasis,
  priceAssessmentLabels,
  priceAssessmentRange,
} from './vehicle-detail';

export function toggleComparison(ids: string[], id: string, limit: number) {
  if (ids.includes(id)) return ids.filter((item) => item !== id);
  return ids.length < limit ? [...ids, id] : ids;
}

function winners(vehicles: CompareVehicle[], score: (vehicle: CompareVehicle) => number | null) {
  const scores = vehicles.flatMap((vehicle) => {
    const value = score(vehicle);
    return value === null ? [] : [{ id: vehicle.listingId, value }];
  });
  if (scores.length < 2) return [];
  const best = Math.min(...scores.map(({ value }) => value));
  return scores.filter(({ value }) => value === best).map(({ id }) => id);
}

export function compareSuperlatives(vehicles: CompareVehicle[]): CompareDeterministic {
  return {
    bestPerformance: winners(vehicles, ({ specification }) => specification.zeroToSixtyTwoSeconds),
    mostEconomical: winners(vehicles, ({ specification }) =>
      specification.combinedMpg === null ? null : -specification.combinedMpg,
    ),
    lowestMileage: winners(vehicles, ({ mileageMiles }) => mileageMiles),
    bestValue: winners(vehicles, ({ equipment, specification, pricePence }) => {
      if (pricePence <= 0) return null;
      const recordedSpecScore =
        1000 +
        Math.min(equipment.length, 20) * 100 +
        (specification.powerBhp ?? 0) * 5 +
        (specification.seats ?? 0) * 200 +
        (specification.bootCapacityLitres ?? 0) * 2;
      return pricePence / recordedSpecScore;
    }),
  };
}

export const compareBadgeLabels = {
  bestPerformance: 'Best performance',
  mostEconomical: 'Most economical',
  lowestMileage: 'Lowest mileage',
  bestValue: 'Best value',
} satisfies Record<keyof CompareDeterministic, string>;

export function comparisonBadges(awards: CompareDeterministic, listingId: string) {
  return (Object.keys(awards) as (keyof CompareDeterministic)[])
    .filter((award) => awards[award].includes(listingId))
    .map((award) => compareBadgeLabels[award]);
}

type Row = [label: string, value: (vehicle: CompareVehicle) => string];
type Section = [section: string, rows: Row[]];
const unavailable = 'Not recorded';
const measure = (value: number | null, unit = '') =>
  value === null ? unavailable : `${value.toLocaleString('en-GB')}${unit ? ` ${unit}` : ''}`;
const words = (value: string | null) => value?.replaceAll('_', ' ').toLowerCase() ?? unavailable;
const yesNo = (value: boolean | null) => (value === null ? unavailable : value ? 'Yes' : 'No');
const marketRange = (assessment: CompareVehicle['priceAssessment']) => {
  const range = priceAssessmentRange(assessment);
  return assessment && range
    ? `${range} based on ${priceAssessmentBasis(assessment)}`
    : 'Insufficient comparable listings';
};

export function comparisonSections(vehicles: CompareVehicle[]): Section[] {
  const today = new Date().toISOString().slice(0, 10);
  const equipment = new Map(
    vehicles.flatMap((vehicle) => vehicle.equipment.map(({ id, name }) => [id, name] as const)),
  );
  const equipmentRows: Row[] = [...equipment]
    .sort((a, b) => a[1].localeCompare(b[1]) || a[0].localeCompare(b[0]))
    .map(([id, name]) => [
      name,
      (v) => (v.equipment.some((item) => item.id === id) ? '✓ Recorded' : '– Not recorded'),
    ]);

  return [
    [
      'Price and mileage',
      [
        ['Advertised price', (v) => money(v.pricePence, 'exact')],
        ['Mileage', (v) => measure(v.mileageMiles, 'miles')],
        ['First registered', (v) => v.firstRegisteredAt ?? unavailable],
        [
          'Age',
          ({ firstRegisteredAt }) => {
            if (!firstRegisteredAt) return unavailable;
            const years = Number(today.slice(0, 4)) - Number(firstRegisteredAt.slice(0, 4));
            const age = Math.max(0, years - Number(today.slice(5) < firstRegisteredAt.slice(5)));
            return measure(age, age === 1 ? 'year' : 'years');
          },
        ],
        [
          'Price assessment',
          (v) =>
            v.priceAssessment ? priceAssessmentLabels[v.priceAssessment.assessment] : unavailable,
        ],
        ['Estimated market range', (v) => marketRange(v.priceAssessment)],
      ],
    ],
    [
      'Performance',
      [
        ['Power', (v) => measure(v.specification.powerBhp, 'bhp')],
        ['Torque', (v) => measure(v.specification.torqueNm, 'Nm')],
        ['0–62 mph', (v) => measure(v.specification.zeroToSixtyTwoSeconds, 'sec')],
        ['Top speed', (v) => measure(v.specification.topSpeedMph, 'mph')],
        ['Engine capacity', (v) => measure(v.specification.engineCapacityCc, 'cc')],
        ['Transmission', (v) => v.specification.transmissions.map(words).join(', ') || unavailable],
        ['Drivetrain', (v) => words(v.specification.drivetrain)],
      ],
    ],
    [
      'Running costs',
      [
        ['Fuel', (v) => words(v.specification.fuel)],
        ['Combined economy', (v) => measure(v.specification.combinedMpg, 'mpg (UK)')],
        ['Tax status', (v) => words(v.taxStatus)],
        [
          'Annual tax',
          (v) => (v.annualTaxPence === null ? unavailable : money(v.annualTaxPence, 'exact')),
        ],
        ['Insurance group', (v) => measure(v.specification.insuranceGroup)],
      ],
    ],
    [
      'Practicality',
      [
        ['Body style', (v) => words(v.specification.bodyStyle)],
        ['Doors', (v) => measure(v.specification.doors)],
        ['Seats', (v) => measure(v.specification.seats)],
        ['Boot capacity', (v) => measure(v.specification.bootCapacityLitres, 'L')],
        ['Length', (v) => measure(v.specification.lengthMm, 'mm')],
        ['Width', (v) => measure(v.specification.widthMm, 'mm')],
        ['Height', (v) => measure(v.specification.heightMm, 'mm')],
      ],
    ],
    [
      'Equipment',
      equipmentRows.length ? equipmentRows : [['Recorded equipment', () => unavailable]],
    ],
    [
      'History and MOT',
      [
        ['Recorded owners', (v) => measure(v.ownersCount)],
        ['Service history declared', (v) => words(v.history.serviceHistoryType)],
        ['Main dealer history declared', (v) => yesNo(v.history.mainDealerHistory)],
        ['Service records available', (v) => yesNo(v.history.serviceRecordsAvailable)],
        [
          'Accident declaration',
          (v) => (v.history.accidentDeclared ? 'Accident declared' : 'No accident declared'),
        ],
        ['Write-off category', (v) => words(v.history.writeOffCategory)],
        ['Imported', (v) => yesNo(v.history.imported)],
        ['Recorded modifications', (v) => measure(v.history.modificationCount)],
        ['MOT status', (v) => words(v.history.motStatus)],
        ['MOT expiry', (v) => v.history.motExpiryDate ?? unavailable],
      ],
    ],
    [
      'Seller and location',
      [
        ['Seller name', (v) => v.seller.displayName],
        ['Seller type', (v) => (v.seller.type === 'DEALER' ? 'Trade' : 'Private')],
        ['Postcode area', (v) => v.locationPostcodeArea ?? unavailable],
        ['Approx. straight-line distance', (v) => measure(v.distanceMiles, 'miles')],
      ],
    ],
  ];
}
