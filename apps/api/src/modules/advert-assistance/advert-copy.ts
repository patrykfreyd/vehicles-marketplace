import type { Listing, Prisma } from '@vehicles-marketplace/db';
import { DraftAdvertSchema, TYRE_CONDITION_LABELS } from '@vehicles-marketplace/validation';

export const advertVehicleInclude = {
  derivative: { include: { generation: { include: { model: { include: { make: true } } } } } },
  equipment: {
    where: { source: 'SELLER_DECLARED' },
    include: { equipment: true },
    orderBy: { id: 'asc' },
  },
  modifications: { orderBy: { id: 'asc' } },
} satisfies Prisma.VehicleInclude;

type AdvertVehicle = Prisma.VehicleGetPayload<{ include: typeof advertVehicleInclude }>;
type AdvertListing = Pick<Listing, 'wizardStep' | 'wizardMileageSet'>;

export function advertMileageSet(listing: AdvertListing) {
  return listing.wizardStep === null || listing.wizardMileageSet;
}

export function advertCopyOptions(listing: AdvertListing, vehicle: AdvertVehicle) {
  const derivative = vehicle.derivative?.status === 'APPROVED' ? vehicle.derivative : null;
  if (!derivative) return null;

  const make = derivative.generation.model.make.name;
  const name = derivative.name.toLowerCase().startsWith(`${make.toLowerCase()} `)
    ? derivative.name
    : `${make} ${derivative.name}`;
  const year = vehicle.firstRegisteredAt?.getUTCFullYear();
  const mileage = advertMileageSet(listing)
    ? `${vehicle.mileageMiles.toLocaleString('en-GB')} miles`
    : '';
  const titles: Record<string, string> = { model: name };
  if (year) titles.registrationYear = `${year} ${name}`;
  if (mileage) titles.mileage = `${name} · ${mileage}`;
  for (const [id, value] of Object.entries(titles)) {
    if (value.length > 160) delete titles[id];
  }
  if (!Object.keys(titles).length) return null;

  const facts: Record<string, string> = {};
  let descriptionLength = name.length;
  function add(id: string, label: string, value: string | null | undefined) {
    const text = value?.trim();
    if (!text) return;
    const fact = `${label}: ${text}`;
    const nextLength = descriptionLength + fact.length + 2;
    if (nextLength > 10_000) return;
    facts[id] = fact;
    descriptionLength = nextLength;
  }

  if (year) add('registrationYear', 'First registered', String(year));
  add('mileage', 'Mileage', mileage);
  add(
    'specification',
    'Catalogue specification',
    [
      derivative.fuel.toLowerCase(),
      derivative.bodyStyle.toLowerCase(),
      derivative.drivetrain,
      derivative.powerBhp === null ? null : `${derivative.powerBhp} bhp`,
    ]
      .filter(Boolean)
      .join(', '),
  );
  if (vehicle.serviceHistoryType && vehicle.serviceHistoryType !== 'UNKNOWN') {
    add(
      'serviceHistory',
      'Seller-declared service history',
      vehicle.serviceHistoryType.toLowerCase(),
    );
  }
  if (vehicle.mainDealerHistory === true)
    add('mainDealerHistory', 'Main dealer history', 'Declared by the seller');
  if (vehicle.serviceRecordsAvailable === true)
    add('serviceRecords', 'Service records', 'Available according to the seller');
  add('condition', 'Seller’s condition notes', vehicle.conditionNotes);
  add('maintenance', 'Seller’s recent maintenance notes', vehicle.recentMaintenanceNotes);
  if (vehicle.tyreCondition)
    add('tyres', 'Seller-declared tyre condition', TYRE_CONDITION_LABELS[vehicle.tyreCondition]);
  if (vehicle.keysCount !== null) add('keys', 'Keys included', String(vehicle.keysCount));
  if (vehicle.ownersCount !== null) add('owners', 'Recorded owners', String(vehicle.ownersCount));
  if (vehicle.accidentDeclared)
    add('accident', 'Accident history', 'Accident declared by the seller');
  if (vehicle.writeOffCategory)
    add('writeOff', 'Recorded write-off category', vehicle.writeOffCategory.replace('_', ' '));
  add('interior', 'Seller-declared interior', vehicle.interiorDescription);
  add('upholstery', 'Seller-declared upholstery', vehicle.upholstery);
  for (const [index, { equipment }] of vehicle.equipment.entries()) {
    add(`equipment${index}`, 'Equipment', equipment.name);
  }
  for (const [index, modification] of vehicle.modifications.entries()) {
    add(
      `modification${index}`,
      'Seller-declared modification',
      [
        modification.category.toLowerCase().replaceAll('_', ' '),
        modification.brand,
        modification.product,
        modification.description,
      ]
        .filter(Boolean)
        .join(' · '),
    );
  }
  add('additionalNotes', 'Seller’s additional notes', vehicle.additionalNotes);

  return { name, titles, facts };
}

export function renderAdvertCopy(
  { name, titles, facts }: NonNullable<ReturnType<typeof advertCopyOptions>>,
  { titleId, factIds }: { titleId: string; factIds: string[] },
) {
  const title = Object.hasOwn(titles, titleId) ? titles[titleId] : Object.values(titles)[0];
  const ids = [...new Set([...factIds, ...Object.keys(facts)])];
  const sections = ids.filter((id) => Object.hasOwn(facts, id)).map((id) => facts[id]);
  return DraftAdvertSchema.parse({ title, description: [name, ...sections].join('\n\n') });
}
