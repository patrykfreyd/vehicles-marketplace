import { db, PERSONALIZATION_VERSION } from '@vehicles-marketplace/db';
import { afterAll, describe, expect, it } from 'vitest';
import { computeProfiles } from './compute-profiles';

describe.skipIf(process.env.WORKER_TEST_HAS_REAL_INFRA !== 'true')(
  'nightly personalization',
  () => {
    const prefix = `test-plan29-${Date.now()}`;
    const buyer = `${prefix}-buyer`;
    const inactive = `${prefix}-inactive`;
    const seller = `${prefix}-seller`;
    const now = new Date();
    const before = (days: number) => new Date(now.getTime() - days * 86_400_000);
    const bmw = `${prefix}-bmw`;
    const porsche = `${prefix}-porsche`;

    afterAll(async () => {
      await db.analyticsEvent.deleteMany({ where: { userId: { in: [buyer, inactive, seller] } } });
      await db.listing.deleteMany({ where: { sellerId: seller } });
      await db.vehicle.deleteMany({ where: { ownerId: seller } });
      await db.derivative.deleteMany({ where: { id: { in: [bmw, porsche] } } });
      await db.generation.deleteMany({ where: { id: { in: [bmw, porsche] } } });
      await db.model.deleteMany({ where: { id: { in: [bmw, porsche] } } });
      await db.make.deleteMany({ where: { id: { in: [bmw, porsche] } } });
      await db.user.deleteMany({ where: { id: { in: [buyer, inactive, seller] } } });
    });

    it('persists decayed taste and additive intent, isolates buyers, and skips inactive users and older retries', async () => {
      await db.user.createMany({
        data: [buyer, inactive, seller].map((id) => ({ id, email: `${id}@example.com` })),
      });
      for (const id of [bmw, porsche]) {
        await db.make.create({ data: { id, name: id } });
        await db.model.create({ data: { id, makeId: id, name: id } });
        await db.generation.create({
          data: { id, modelId: id, code: id, productionStartYear: 2020 },
        });
        await db.derivative.create({
          data: {
            id,
            generationId: id,
            name: id,
            bodyStyle: 'COUPE',
            fuel: 'PETROL',
            drivetrain: id === bmw ? 'AWD' : 'RWD',
            transmissions: [id === bmw ? 'DCT' : 'MANUAL'],
            powerBhp: id === bmw ? 503 : 395,
          },
        });
        await db.vehicle.create({
          data: {
            id,
            ownerId: seller,
            registration: 'AB12CDE',
            mileageMiles: 12_000,
            derivativeId: id,
          },
        });
        await db.listing.create({
          data: { id, vehicleId: id, sellerId: seller, pricePence: 4_900_000 },
        });
      }
      const evidence = [
        { eventName: 'LISTING_VIEW', days: 35, listingId: porsche, sessionId: 'old' },
        { eventName: 'LISTING_VIEW', days: 2, sessionId: 'first' },
        { eventName: 'LISTING_VIEW', days: 1.9, sessionId: 'first' },
        { eventName: 'LISTING_VIEW', days: 1, sessionId: 'second' },
        { eventName: 'LISTING_DWELL', days: 0.9, properties: { durationMs: 61_000 } },
        { eventName: 'PHOTO_INTERIOR_VIEW', days: 0.8 },
        { eventName: 'COMPARE_ADD', days: 0.7 },
        { eventName: 'COMPARE_VIEW', days: 0.6 },
        { eventName: 'LIKE', days: 0.5 },
        { eventName: 'WATCHLIST_ADD', days: 0.4 },
        { eventName: 'MESSAGE_STARTED', days: 0.3 },
        { eventName: 'VIEWING_REQUESTED', days: 0.2 },
        { eventName: 'LISTING_VIEW', days: 0.1, userId: seller },
        { eventName: 'LISTING_VIEW', days: 35, userId: inactive },
      ];
      await db.analyticsEvent.createMany({
        data: evidence.map(({ days, ...event }, index) => ({
          id: `${prefix}-event-${index}`,
          listingId: bmw,
          sessionId: 'second',
          userId: buyer,
          occurredAt: before(days),
          ...event,
        })),
      });
      await computeProfiles(db, now);
      const profile = await db.userInterestProfile.findUniqueOrThrow({ where: { userId: buyer } });
      expect(profile).toMatchObject({
        algorithmVersion: PERSONALIZATION_VERSION,
        computedAt: now,
        weights: {
          interactions: 10,
          models: { [bmw]: 1, [porsche]: expect.any(Number) },
          attributes: {
            'drivetrain:AWD': expect.any(Number),
            'transmission:DCT': expect.any(Number),
          },
        },
      });
      const weights = profile.weights as { models: Record<string, number> };
      expect(weights.models[porsche]).toBeLessThan(1 / 49);
      const score = await db.buyerIntentScore.findUniqueOrThrow({
        where: { userId_listingId: { userId: buyer, listingId: bmw } },
      });
      expect(score.score).toBe(49);
      expect(
        await db.buyerIntentScore.count({ where: { userId: { in: [seller, inactive] } } }),
      ).toBe(0);
      expect(await db.userInterestProfile.count({ where: { userId: inactive } })).toBe(0);
      await computeProfiles(db, before(0.25));
      expect(await db.buyerIntentScore.findUnique({ where: { id: score.id } })).toEqual(score);
    });
  },
);
