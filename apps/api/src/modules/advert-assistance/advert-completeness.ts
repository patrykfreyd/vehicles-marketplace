import type { Listing, Vehicle } from '@vehicles-marketplace/db';
import type { AdvertCompleteness, MediaCoverage } from '@vehicles-marketplace/validation';
import { advertMileageSet } from './advert-copy';

const PHOTO_CHECKS = {
  EXTERIOR: { field: 'exteriorPhotos', points: 4, message: 'Exterior photo coverage incomplete' },
  INTERIOR: { field: 'interiorPhotos', points: 2, message: 'Interior photo coverage incomplete' },
  ENGINE: { field: 'enginePhoto', points: 2, message: 'Engine photo missing' },
  BOOT: { field: 'bootPhoto', points: 2, message: 'Boot photo missing' },
};

export function advertCompleteness(
  listing: Pick<
    Listing,
    'wizardStep' | 'wizardMileageSet' | 'title' | 'description' | 'pricePence'
  >,
  vehicle: Pick<
    Vehicle,
    | 'serviceHistoryType'
    | 'recentMaintenanceNotes'
    | 'keysCount'
    | 'tyreCondition'
    | 'conditionNotes'
  > & { derivative: { status: string } | null },
  { missing }: MediaCoverage,
  section: 'all' | 'vehicle' | 'copy' = 'all',
): AdvertCompleteness {
  const result: AdvertCompleteness = { score: 0, items: [] };
  function check(
    field: string,
    points: number,
    present: boolean,
    message: string,
    showSuccess = true,
  ) {
    if (present) {
      result.score += points;
      if (showSuccess) result.items.push({ field, status: 'OK' });
    } else {
      result.items.push({ field, status: 'WARNING', message });
    }
  }

  if (section !== 'copy') {
    check('mileage', 12, advertMileageSet(listing), 'Mileage missing');
    check(
      'serviceHistory',
      12,
      Boolean(vehicle.serviceHistoryType && vehicle.serviceHistoryType !== 'UNKNOWN'),
      'Service history missing',
    );
    check(
      'specification',
      14,
      vehicle.derivative?.status === 'APPROVED',
      'Vehicle specification missing',
    );
    check(
      'recentMaintenance',
      8,
      Boolean(vehicle.recentMaintenanceNotes?.trim()),
      'Recent maintenance missing',
    );
    check('keysCount', 6, vehicle.keysCount !== null, 'Number of keys missing');
    check('tyreCondition', 4, vehicle.tyreCondition !== null, 'Tyre condition missing');
    check(
      'conditionNotes',
      4,
      Boolean(vehicle.conditionNotes?.trim()),
      'Cosmetic condition missing',
    );
  }
  if (section === 'vehicle') return { ...result, score: Math.round((result.score / 60) * 100) };
  check('title', 8, Boolean(listing.title?.trim()), 'Advert title missing', false);
  check(
    'description',
    12,
    Boolean(listing.description?.trim()),
    'Advert description missing',
    false,
  );
  if (section === 'copy') return { ...result, score: result.score * 5 };
  check('price', 10, listing.pricePence > 0, 'Price missing', false);
  for (const [category, { field, points, message }] of Object.entries(PHOTO_CHECKS)) {
    check(field, points, !missing.some((item) => item === category), message, false);
  }
  return result;
}
