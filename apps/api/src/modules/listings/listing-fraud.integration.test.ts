import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, lockFraudChecks, recordPhotoHash } from '@vehicles-marketplace/db';
import { createId } from '@vehicles-marketplace/utils';
import type { CurrentUser } from '@vehicles-marketplace/validation';
import type { StorageService } from '@vehicles-marketplace/storage';
import { VehiclesService } from '../vehicles/vehicles.service';
import { SearchService } from '../search/search.service';
import { PricingService } from '../pricing/pricing.service';
import { ListingsService } from './listings.service';
import {
  FakePostcodeGeocoder,
  FIXTURE_POSTCODE_LONDON,
  FIXTURE_POSTCODE_MACCLESFIELD,
} from './geocoding/postcode-geocoder.fake';

describe.skipIf(process.env.API_TEST_HAS_REAL_DB !== 'true')('Listing fraud signals', () => {
  const fixture = `test-fraud-${randomUUID()}`;
  const users = Array.from({ length: 4 }, (_, i) => `${fixture}-${i}`);
  const ids: string[] = [];
  const service = new ListingsService(
    new VehiclesService(),
    new FakePostcodeGeocoder(),
    undefined,
    undefined,
    new PricingService(new SearchService({} as StorageService)),
  );
  const user = (id: string): CurrentUser => ({
    id,
    email: `${id}@example.com`,
    emailVerified: true,
    displayName: id,
    isAdmin: false,
  });

  beforeAll(async () => {
    await db.user.createMany({ data: users.map((id) => ({ id, email: `${id}@example.com` })) });
    await db.make.create({ data: { id: fixture, name: fixture } });
    await db.model.create({ data: { id: fixture, makeId: fixture, name: 'Saloon' } });
    await db.generation.create({
      data: { id: fixture, modelId: fixture, code: 'Test', productionStartYear: 2020 },
    });
    await db.derivative.create({
      data: {
        id: fixture,
        generationId: fixture,
        name: 'Saloon',
        status: 'APPROVED',
        bodyStyle: 'SALOON',
        fuel: 'PETROL',
        drivetrain: 'RWD',
      },
    });
  });

  afterAll(async () => {
    await db.fraudFlag.deleteMany({ where: { entityId: { in: [...ids, ...users] } } });
    await db.listing.deleteMany({ where: { id: { in: ids } } });
    await db.vehicle.deleteMany({ where: { ownerId: { in: users } } });
    await db.derivative.deleteMany({ where: { id: fixture } });
    await db.generation.deleteMany({ where: { id: fixture } });
    await db.model.deleteMany({ where: { id: fixture } });
    await db.make.deleteMany({ where: { id: fixture } });
    await db.user.deleteMany({ where: { id: { in: users } } });
  });

  async function draft(seller: string, registration: string, pricePence = 2_000_000, ip?: string) {
    const vehicle = await db.vehicle.create({
      data: {
        id: createId('veh'),
        ownerId: seller,
        derivativeId: fixture,
        registration,
        mileageMiles: 20_000,
      },
    });
    const listing = await service.create(
      user(seller),
      {
        vehicleId: vehicle.id,
        pricePence,
        locationCountry: 'GB',
        postcode: FIXTURE_POSTCODE_MACCLESFIELD,
      },
      ip,
    );
    ids.push(listing.id);
    const media = await db.media.create({
      data: {
        id: createId('med'),
        listingId: listing.id,
        status: 'DONE',
        originalPath: 'fixture.jpg',
      },
    });
    return { listing, media };
  }

  async function publish(seller: string, id: string) {
    return service.updateStatus(user(seller), id, 'LIVE');
  }

  it('detects active duplicate registrations and photos, excludes own photos, and uses comparable prices', async () => {
    const seller = users[0]!;
    const other = users[1]!;
    const first = await draft(seller, 'FR31ABC');
    const own = await draft(seller, 'FR31ABD');
    const cheap = await draft(other, 'fr31 abc', 300_000);
    const regular = await draft(seller, 'FR31ABE');
    const hash = '123456789abcdef0123456789abcdef0123456';
    for (const { media } of [first, own, cheap]) {
      await db.$transaction(async (tx) => {
        await lockFraudChecks(tx);
        await recordPhotoHash(
          tx,
          media.id,
          media.id === cheap.media.id ? `0${hash.slice(1)}` : hash,
        );
      });
    }
    for (const { listing } of [first, own, regular]) await publish(seller, listing.id);
    expect(
      await db.fraudFlag.count({
        where: { entityId: own.listing.id, flagType: 'DUPLICATE_PHOTO_SUSPECTED' },
      }),
    ).toBe(0);
    await publish(other, cheap.listing.id);
    const flags = await db.fraudFlag.findMany({ where: { entityId: cheap.listing.id } });
    expect(flags).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          flagType: 'DUPLICATE_PHOTO_SUSPECTED',
          details: expect.objectContaining({
            matchedListingId: first.listing.id,
            similarity: 127 / 128,
          }),
        }),
        expect.objectContaining({
          flagType: 'DUPLICATE_REGISTRATION',
          details: expect.objectContaining({
            matchedListingId: first.listing.id,
            registration: 'FR31ABC',
          }),
        }),
        expect.objectContaining({
          flagType: 'SUSPICIOUSLY_LOW_PRICE',
          details: expect.objectContaining({ comparableCount: 3, medianPricePence: 2_000_000 }),
        }),
      ]),
    );
    expect(
      await db.fraudFlag.count({
        where: { entityId: regular.listing.id, flagType: 'SUSPICIOUSLY_LOW_PRICE' },
      }),
    ).toBe(0);
    await service.updateStatus(user(other), cheap.listing.id, 'PAUSED');
    await publish(other, cheap.listing.id);
    expect(await db.fraudFlag.count({ where: { entityId: cheap.listing.id } })).toBe(flags.length);
    await service.update(user(other), cheap.listing.id, { postcode: FIXTURE_POSTCODE_LONDON });
    expect(
      await db.fraudFlag.findFirst({
        where: { entityId: cheap.listing.id, flagType: 'UNUSUAL_LOCATION_CHANGE' },
      }),
    ).toMatchObject({
      details: { thresholdMiles: 100 },
    });
    await service.update(user(seller), regular.listing.id, { pricePence: 100_000 });
    expect(
      await db.fraudFlag.findFirst({
        where: { entityId: regular.listing.id, flagType: 'SUSPICIOUSLY_LOW_PRICE' },
      }),
    ).toMatchObject({ details: { pricePence: 100_000 } });
  }, 30_000);

  it('flags the sixth active private listing, including concurrent publications', async () => {
    const seller = users[2]!;
    const drafts = [];
    for (let i = 0; i < 6; i++) drafts.push(await draft(seller, `FR31V${i}`));
    for (const { listing } of drafts.slice(0, 4)) await publish(seller, listing.id);
    expect(
      await db.fraudFlag.count({
        where: { entityId: seller, flagType: 'DEALER_VOLUME_HEURISTIC' },
      }),
    ).toBe(0);
    await Promise.all(drafts.slice(4).map(({ listing }) => publish(seller, listing.id)));
    expect(
      await db.fraudFlag.findFirst({
        where: { entityId: seller, flagType: 'DEALER_VOLUME_HEURISTIC' },
      }),
    ).toMatchObject({
      details: { activeCount: 6, threshold: 5 },
    });
  }, 30_000);

  it('detects combined private listing volume from shared creation IPs', async () => {
    const ip = '203.0.113.19';
    const linkedSeller = users[0]!;
    const seller = users[3]!;
    await db.user.update({ where: { id: linkedSeller }, data: { registrationIp: ip } });
    for (let i = 0; i < 3; i++) {
      const { listing } = await draft(seller, `FR31IP${i}`, 2_000_000, ip);
      expect(await db.listing.findUnique({ where: { id: listing.id } })).toMatchObject({
        createdFromIp: ip,
      });
      expect(listing).not.toHaveProperty('createdFromIp');
      await publish(seller, listing.id);
    }
    expect(
      await db.fraudFlag.findFirst({
        where: { entityId: seller, flagType: 'DEALER_VOLUME_HEURISTIC' },
      }),
    ).toMatchObject({
      details: {
        reason: 'shared_creation_ip_listing_volume',
        combinedActiveCount: 6,
        linkedSellers: expect.arrayContaining([
          { sellerId: linkedSeller, activeCount: 3 },
          { sellerId: seller, activeCount: 3 },
        ]),
      },
    });
  }, 30_000);
});
