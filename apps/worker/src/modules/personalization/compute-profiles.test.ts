import { type PersonalizationListing } from '@vehicles-marketplace/db';
import { expect, it } from 'vitest';
import { deriveProfile } from './compute-profiles';

function car(id: string, equipmentId: string): PersonalizationListing {
  return {
    id,
    sellerId: 'seller',
    pricePence: 4_900_000,
    latitude: null,
    longitude: null,
    vehicle: {
      firstRegisteredAt: new Date('2022-01-01'),
      mileageMiles: 20_000,
      colourFamily: 'BLUE',
      manufacturerColourId: null,
      equipment: [{ equipmentId }],
      modifications: [],
      derivative: {
        id,
        generationId: id,
        generation: { modelId: id, model: { makeId: id } },
        bodyStyle: 'COUPE',
        fuel: 'PETROL',
        transmissions: ['MANUAL'],
        drivetrain: 'RWD',
        engineFamily: 'S58',
        configuration: 'INLINE_6',
        aspiration: 'TWIN_TURBO',
        engineCapacityCc: 2993,
        powerBhp: 503,
        torqueNm: 650,
        zeroToSixtyTwoSeconds: 4,
        specialEdition: false,
        seats: 4,
        doors: 2,
      },
    },
  };
}

it('halves a 30-day-old preference and deduplicates points without decaying the intent score', () => {
  const now = new Date('2026-12-16T02:30:00Z');
  const older = new Date(now.getTime() - 30 * 86_400_000);
  const like = {
    eventName: 'LIKE',
    listingId: 'm4',
    sessionId: 'current',
    occurredAt: now,
    properties: null,
  };
  const { weights, scores } = deriveProfile(
    [
      { ...like, listingId: 'm3', sessionId: 'previous', occurredAt: older },
      {
        ...like,
        eventName: 'DETAIL_OPENED',
        properties: { distanceMiles: 12 },
      },
      like,
      like,
    ],
    [car('m3', 'heated-seats'), car('m4', 'carbon-bucket-seats')],
    now,
  );
  expect(scores).toEqual(
    new Map([
      ['m3', 2],
      ['m4', 2],
    ]),
  );
  expect(weights).toMatchObject({
    interactions: 2,
    models: { m3: 0.5, m4: 1 },
    attributes: {
      'equipment:heated-seats': 1 / 3,
      'equipment:carbon-bucket-seats': 2 / 3,
      'distance:1': 2 / 3,
      'transmission:MANUAL': 1,
      'price:6': 1,
    },
  });
});
