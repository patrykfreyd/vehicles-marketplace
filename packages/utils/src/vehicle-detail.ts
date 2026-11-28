import type {
  Media,
  PriceAssessment,
  VehicleDetailResponse,
} from '@vehicles-marketplace/validation';

export const priceAssessmentLabels: Record<PriceAssessment['assessment'], string> = {
  GREAT_PRICE: 'Great Price',
  GOOD_PRICE: 'Good Price',
  FAIR_PRICE: 'Fair Price',
  HIGH_PRICE: 'High Price',
  INSUFFICIENT_DATA: 'Insufficient comparable listings',
};

const comparabilityLabels: Record<NonNullable<PriceAssessment['comparabilityTier']>, string> = {
  EXACT_DERIVATIVE: 'same derivative',
  SAME_GENERATION: 'same generation',
  SAME_MODEL: 'same model',
};

export function priceAssessmentBasis({ comparableCount, comparabilityTier }: PriceAssessment) {
  const listings = comparableCount === 1 ? 'comparable listing' : 'comparable listings';
  const tier = comparabilityTier ? ` (${comparabilityLabels[comparabilityTier]})` : '';
  return `${comparableCount} ${listings}${tier}`;
}

export function priceAssessmentRange(assessment: PriceAssessment | null | undefined) {
  if (
    !assessment ||
    assessment.assessment === 'INSUFFICIENT_DATA' ||
    assessment.marketRangeLowPence === undefined ||
    assessment.marketRangeHighPence === undefined
  )
    return undefined;
  return `${money(assessment.marketRangeLowPence, 'exact')}–${money(assessment.marketRangeHighPence, 'exact')}`;
}

export type PhotoGroup = 'EXTERIOR' | 'INTERIOR' | 'OTHER';
export function coverPhotoGroup(media: Media[]): PhotoGroup {
  const cover = media.find((photo) => photo.status === 'DONE' && photo.isCoverPhoto);
  if (!cover) return 'EXTERIOR';
  const { category } = cover;
  if (category === 'EXTERIOR' || category === 'INTERIOR') return category;
  return 'OTHER';
}

export function galleryPhotos(media: Media[], group: PhotoGroup) {
  return media
    .filter(
      (m) =>
        m.status === 'DONE' &&
        (group === 'OTHER'
          ? !['EXTERIOR', 'INTERIOR'].includes(m.category ?? '')
          : m.category === group),
    )
    .sort(
      (a, b) =>
        Number(Boolean(b.isCoverPhoto)) - Number(Boolean(a.isCoverPhoto)) ||
        a.position - b.position,
    );
}
export function photoIndex(position: number, count: number) {
  return Math.min(Math.max(0, position), Math.max(0, count - 1));
}
export function photoUrl(photo: Media, size: 'large' | 'medium') {
  return (
    (size === 'large' ? photo.largeUrl : photo.mediumUrl) ??
    photo.mediumUrl ??
    photo.largeUrl ??
    photo.originalUrl
  );
}
export function money(pence: number, precision: 'whole' | 'exact' = 'whole') {
  const fractionDigits = precision === 'exact' && pence % 100 !== 0 ? 2 : 0;
  return new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency: 'GBP',
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(pence / 100);
}
const display = (value: unknown) =>
  value === null || value === undefined
    ? 'Not recorded'
    : Array.isArray(value)
      ? value.join(', ') || 'Not recorded'
      : typeof value === 'boolean'
        ? value
          ? 'Yes'
          : 'No'
        : String(value).replaceAll('_', ' ');
export function specRows(values: Record<string, unknown>): Array<[string, string]> {
  return Object.entries(values).map(([label, value]) => [label, display(value)]);
}

export function performanceRows(
  s:
    | VehicleDetailResponse['derivative']
    | {
        powerBhp?: number;
        torqueNm?: number;
        zeroToSixtyTwoSeconds?: number;
        topSpeedMph?: number;
      },
) {
  return specRows({
    'Power (bhp)': s?.powerBhp,
    'Torque (Nm)': s?.torqueNm,
    '0–62 mph (seconds)': s?.zeroToSixtyTwoSeconds,
    'Top speed (mph)': s?.topSpeedMph,
  });
}

export function detailSections(d: VehicleDetailResponse): Record<string, Array<[string, string]>> {
  const v = d.vehicle,
    s = d.derivative;
  const rows = specRows;
  return {
    Overview: rows({
      Description: d.listing.description,
      ...(v.conditionNotes ? { Condition: v.conditionNotes } : {}),
      ...(v.additionalNotes ? { 'Additional notes': v.additionalNotes } : {}),
      'AI vehicle summary':
        d.aiSummary?.summary ?? 'Summary is being prepared or is currently unavailable.',
      Mileage: `${v.mileageMiles.toLocaleString('en-GB')} miles`,
      Location: d.listing.locationPostcodeArea,
      Status: d.listing.status,
    }),
    Specification: rows({
      Make: d.make?.name,
      Model: d.model?.name,
      Generation: d.generation?.code,
      Derivative: s?.name,
      'Body style': s?.bodyStyle,
      Fuel: s?.fuel,
      Transmission: s?.transmissions,
      Drivetrain: s?.drivetrain,
      Doors: s?.doors,
      Seats: s?.seats,
      'Engine capacity (cc)': s?.engineCapacityCc,
      Cylinders: s?.cylinders,
      Configuration: s?.configuration,
      Aspiration: s?.aspiration,
      'Engine family': s?.engineFamily,
      Colour: v.colourFamily,
      Interior: v.interiorDescription,
      Upholstery: v.upholstery,
    }),
    Equipment: [
      ...d.equipment.map((e) => [e.name, display(e.source)] as [string, string]),
      ...d.modifications.map(
        (m) =>
          [
            `Modification: ${display(m.category)}`,
            [m.brand, m.product, m.description].filter(Boolean).join(' ') || 'Declared',
          ] as [string, string],
      ),
      ...(!d.equipment.length && !d.modifications.length
        ? [
            [
              'Equipment',
              'No equipment or modifications recorded; absence is not established.',
            ] as [string, string],
          ]
        : []),
    ],
    Performance: performanceRows(s),
    'Running Costs': rows({
      'DVLA tax status': d.runningCosts.taxStatus,
      Availability: d.runningCosts.note,
    }),
    Dimensions: rows({ Availability: d.dimensions.note }),
    History: rows({
      'First registered': v.firstRegisteredAt?.slice(0, 10),
      Owners: v.ownersCount,
      'Seller-declared service history': v.serviceHistoryType,
      'Main dealer history': v.mainDealerHistory,
      'Service records available': v.serviceRecordsAvailable,
      'UK supplied': v.ukSupplied,
      Imported: v.imported,
      'Import country': v.importCountry,
      'Accident declared': v.accidentDeclared,
      'Write-off category': v.writeOffCategory,
      'Mileage check': d.mileageConsistency,
      'History checks':
        'Seller declarations are unverified. Finance, stolen and VIN checks have not been performed.',
    }),
    MOT: [
      ...rows({
        'DVLA MOT status': v.dvlaMotStatus,
        'DVLA MOT expiry': v.dvlaMotExpiryDate?.slice(0, 10),
        'History last fetched': d.motFetchedAt?.slice(0, 10),
        'Mileage check': d.mileageConsistency,
      }),
      ...d.motHistory.map(
        (t) =>
          [
            t.testDate.slice(0, 10),
            `${t.result} · ${t.odometerValue ?? 'Unknown'} ${t.odometerUnit ?? ''}\n${[...t.advisories.map((a) => `Advisory: ${a}`), ...t.defects].join('\n')}`,
          ] as [string, string],
      ),
      ...(!d.motHistory.length
        ? [
            [
              'MOT records',
              d.motFetchedAt
                ? 'No tests returned by DVSA.'
                : 'History is being fetched or is currently unavailable.',
            ] as [string, string],
          ]
        : []),
    ],
    'Price History': d.priceHistory.map((p, i) => [
      p.changedAt.slice(0, 10),
      `${money(p.pricePence)}${i ? ` (${p.pricePence >= d.priceHistory[i - 1]!.pricePence ? '+' : '−'}${money(Math.abs(p.pricePence - d.priceHistory[i - 1]!.pricePence))})` : ' · Listed'}`,
    ]),
    Seller: rows({
      Name: d.sellerSummary.displayName,
      Type: d.sellerSummary.type,
      'Member since': d.sellerSummary.memberSince.slice(0, 10),
    }),
  };
}
