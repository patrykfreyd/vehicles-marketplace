import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { db } from '@vehicles-marketplace/db';
import { loadEnv, type Env } from '@vehicles-marketplace/config';
import { LocalStorageService } from '@vehicles-marketplace/storage';
import Redis from 'ioredis';
import { VehicleDetailService } from './vehicle-detail.service';
import { ListingsService } from './listings.service';
import { ListingsController } from './listings.controller';
import { VehicleDetailController } from './vehicle-detail.controller';
import { VehiclesService } from '../vehicles/vehicles.service';
import { VehiclesController } from '../vehicles/vehicles.controller';
import { SearchService } from '../search/search.service';
import { PricingService } from '../pricing/pricing.service';
import { PublicPagesService } from '../research/public-pages.service';
import { FakePostcodeGeocoder } from './geocoding/postcode-geocoder.fake';
import { VEHICLE_AI_RATE_SCRIPT } from './vehicle-ai-throttle.guard';
import { FakeDvsaMotClient, listingFacts } from '@vehicles-marketplace/vehicle-intelligence';
import { SearchRequestSchema, type CurrentUser } from '@vehicles-marketplace/validation';
import type { DetailJobsService } from './detail-jobs.service';

const enabled = process.env.API_TEST_HAS_REAL_DB === 'true' && Boolean(process.env.REDIS_URL);
describe.skipIf(!enabled)('Vehicle detail with real Postgres and Redis', () => {
  const prefix = 'test-detail15';
  const user: CurrentUser = {
    id: prefix,
    email: `${prefix}@example.com`,
    displayName: 'Seller',
    emailVerified: true,
    isAdmin: false,
  };
  let redis: Redis;
  let service: VehicleDetailService;
  let listings: ListingsService;
  let search: SearchService;
  let pricing: PricingService;
  let publicPages: PublicPagesService;
  const refresh = vi.fn().mockResolvedValue(undefined);
  beforeAll(async () => {
    redis = new Redis(process.env.REDIS_URL!);
    const storage = new LocalStorageService({
      uploadRoot: '.data/test-detail',
      publicUploadUrl: 'https://photos.example',
    });
    listings = new ListingsService(new VehiclesService(), new FakePostcodeGeocoder(), {
      refresh,
    } as unknown as DetailJobsService);
    search = new SearchService(storage);
    publicPages = new PublicPagesService(storage);
    pricing = new PricingService(search);
    service = new VehicleDetailService(
      listings,
      search,
      redis,
      storage,
      new ConfigService<Env, true>(
        loadEnv({
          ...process.env,
          AUTH_SECRET: 'test-only-detail-secret',
          OPENAI_API_KEY: '',
          APP_ENV: 'test',
        }),
      ),
      pricing,
    );
    await db.user.create({ data: { id: prefix, email: user.email, displayName: 'Detail seller' } });
    await db.make.create({ data: { id: prefix, name: 'Detail Make' } });
    await db.model.create({ data: { id: prefix, name: 'Detail Model', makeId: prefix } });
    await db.generation.createMany({
      data: [
        { id: prefix, modelId: prefix, code: 'G1', productionStartYear: 2020 },
        { id: `${prefix}-other`, modelId: prefix, code: 'G2', productionStartYear: 2020 },
      ],
    });
    for (const generationId of [prefix, `${prefix}-other`])
      await db.derivative.create({
        data: {
          id: generationId,
          generationId,
          name: 'Detail derivative',
          bodyStyle: 'COUPE',
          fuel: 'PETROL',
          drivetrain: 'RWD',
          status: 'APPROVED',
        },
      });
    for (let i = 0; i < 12; i++) {
      await db.vehicle.create({
        data: {
          id: `${prefix}-${i}`,
          ownerId: prefix,
          registration: 'AB12CDE',
          mileageMiles: 32000,
          firstRegisteredAt: new Date('2021-01-01'),
          derivativeId: i === 11 ? `${prefix}-other` : prefix,
          serviceHistoryType: 'PARTIAL',
        },
      });
      await db.listing.create({
        data: {
          id: `${prefix}-${i}`,
          vehicleId: `${prefix}-${i}`,
          sellerId: prefix,
          title: 'Vehicle',
          description: 'Seller description',
          status: i === 0 ? 'DRAFT' : i === 10 ? 'PAUSED' : i === 9 ? 'RESERVED' : 'LIVE',
          pricePence: 1000000 + i * 10000,
        },
      });
      await db.listingPriceHistory.create({
        data: {
          id: `${prefix}-${i}`,
          listingId: `${prefix}-${i}`,
          pricePence: 1000000 + i * 10000,
        },
      });
    }
    await db.media.create({
      data: {
        id: prefix,
        listingId: `${prefix}-0`,
        originalPath: 'original.jpg',
        largePath: 'large.webp',
        mediumPath: 'medium.webp',
        thumbnailPath: 'thumbnail.webp',
        category: 'EXTERIOR',
        status: 'DONE',
      },
    });
    const tests = await new FakeDvsaMotClient().lookup();
    await db.vehicleMotHistory.createMany({
      data: tests.map((t) => ({
        ...t,
        id: `${prefix}-${t.testId}`,
        vehicleId: `${prefix}-0`,
        testDate: new Date(t.testDate),
        fetchedAt: new Date(t.fetchedAt),
      })),
    });
    await db.vehicle.update({ where: { id: `${prefix}-0` }, data: { motFetchedAt: new Date() } });
  });
  afterAll(async () => {
    const listingIds = Array.from({ length: 12 }, (_, i) => `${prefix}-${i}`);
    await db.media.deleteMany({ where: { listingId: { in: listingIds } } });
    await db.listingPriceHistory.deleteMany({ where: { listingId: { in: listingIds } } });
    await db.listing.deleteMany({ where: { id: { in: listingIds } } });
    await db.vehicle.deleteMany({ where: { id: { in: listingIds } } });
    await db.derivative.deleteMany({ where: { id: { in: [prefix, `${prefix}-other`] } } });
    await db.generation.deleteMany({ where: { modelId: prefix } });
    await db.model.delete({ where: { id: prefix } });
    await db.make.delete({ where: { id: prefix } });
    await db.user.delete({ where: { id: prefix } });
    const keys = await redis.keys(`*${prefix}*`);
    if (keys.length) await redis.del(...keys);
    redis.disconnect();
  });
  it('publishes, queues once, caches all sections for 60 seconds and masks registration for every reader', async () => {
    await listings.updateStatus(user, `${prefix}-0`, 'LIVE');
    expect(refresh).toHaveBeenCalledWith(`${prefix}-0`);
    const detail = await service.detail(user, `${prefix}-0`);
    expect(detail.vehicle.registration).not.toBe('AB12CDE');
    expect(detail.listing.vehicle.registration).toBe(detail.vehicle.registration);
    expect(detail.derivative?.name).toBe('Detail derivative');
    expect(detail.media[0]?.largeUrl).toContain('large.webp');
    expect(detail.motHistory).toHaveLength(2);
    expect(detail.mileageConsistency).toBe('NO_DECREASE_DETECTED');
    expect(detail.priceAssessment?.assessment).toBe('GREAT_PRICE');
    expect(await service.priceAssessment(user, `${prefix}-0`)).toEqual(detail.priceAssessment);
    expect(detail.sellerSummary.displayName).toBe('Detail seller');
    expect(detail.runningCosts.note).toContain('not available');
    expect(detail.dimensions.note).toContain('not available');
    const keys = await redis.keys(`DETAIL:${prefix}-0:*`);
    expect(await redis.ttl(keys[0]!)).toBeGreaterThanOrEqual(59);
    expect(await redis.ttl(keys[0]!)).toBeLessThanOrEqual(60);
    expect(detail.viewerCanManage).toBe(true);
    expect(await service.detail({ ...user, id: 'stranger' }, `${prefix}-0`)).toEqual({
      ...detail,
      viewerCanManage: false,
    });
  });
  it('uses current verification flags when the rest of the detail response is cached', async () => {
    const listingId = `${prefix}-0`;
    await service.detail(user, listingId);
    await db.vehicle.update({
      where: { id: listingId },
      data: { registrationVerified: true, mileageConsistencyFlag: true },
    });
    await db.user.update({
      where: { id: prefix },
      data: { emailVerified: true, phoneVerified: true },
    });
    const updated = await service.detail(user, listingId);
    expect(updated.vehicle.verifiedVehicle).toBe(true);
    expect(updated.listing.vehicle.verifiedVehicle).toBe(true);
    expect(updated.sellerSummary.verifiedSeller).toBe(true);
    expect(await publicPages.listing(listingId)).toMatchObject({
      verifiedVehicle: true,
      verifiedSeller: true,
    });
    await db.vehicle.update({ where: { id: listingId }, data: { mileageConsistencyFlag: false } });
    expect((await service.detail(user, listingId)).vehicle.verifiedVehicle).toBe(false);
  });
  it('does not trigger summaries for price-only changes but triggers description changes', async () => {
    refresh.mockClear();
    const before = await listingFacts(`${prefix}-0`);
    await listings.update(user, `${prefix}-0`, { pricePence: 990000 });
    expect(refresh).not.toHaveBeenCalled();
    expect((await listingFacts(`${prefix}-0`)).inputHash).toBe(before.inputHash);
    await listings.update(user, `${prefix}-0`, { description: 'Updated seller description' });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect((await listingFacts(`${prefix}-0`)).inputHash).not.toBe(before.inputHash);
    expect((await service.detail(user, `${prefix}-0`)).priceHistory).toHaveLength(2);
  });
  it('returns only live/reserved same-generation similar cars and excludes the current listing', async () => {
    const result = await service.similar(user, `${prefix}-0`);
    expect(result.items.length).toBeGreaterThan(0);
    expect(result.total).toBe(9);
    expect(
      result.items.every(
        (i) =>
          i.listingId !== `${prefix}-0` &&
          i.generationId === prefix &&
          ['LIVE', 'RESERVED'].includes(i.status),
      ),
    ).toBe(true);
  });
  it('grounds service history and rejects hidden listings despite a warm cache', async () => {
    expect(
      (await service.ask(user, `${prefix}-0`, 'Does it have full service history?')).answer,
    ).toContain('PARTIAL');
    expect(
      (await service.ask(user, `${prefix}-0`, 'What commonly goes wrong with this engine?')).answer,
    ).toContain('General automotive knowledge');
    await service.detail(user, `${prefix}-0`);
    await listings.updateStatus(user, `${prefix}-0`, 'PAUSED');
    await expect(service.detail({ ...user, id: 'stranger' }, `${prefix}-0`)).rejects.toMatchObject({
      status: 404,
    });
    await expect(
      service.ask({ ...user, id: 'stranger' }, `${prefix}-0`, 'History?'),
    ).rejects.toMatchObject({ status: 404 });
  });
  it('enforces exactly 30 questions per rolling hour atomically in Redis', async () => {
    const key = `VEHICLE_AI_RATE:${prefix}:fixture`;
    const now = Date.now();
    const results = await Promise.all(
      Array.from({ length: 31 }, (_, i) => redis.eval(VEHICLE_AI_RATE_SCRIPT, 1, key, now, `${i}`)),
    );
    expect(results.filter((v) => v === 1)).toHaveLength(30);
    expect(results.filter((v) => v === 0)).toHaveLength(1);
    expect(await redis.eval(VEHICLE_AI_RATE_SCRIPT, 1, key, now + 3600001, 'later')).toBe(1);
  });

  it('values an advert using the closest tier with enough listings and keeps simulations read-only', async () => {
    const id = `${prefix}-0`;
    const ids = Array.from({ length: 12 }, (_, i) => `${prefix}-${i}`);
    const exact = ids.slice(1, 9);
    const status = new ListingsController(listings);
    const detail = new VehicleDetailController(service);
    const vehicles = new VehiclesController(new VehiclesService(), pricing);

    const unpricedSale = await status.updateStatus(user, ids[9]!, { status: 'SOLD' });
    expect(await detail.priceAssessment(user, id)).toMatchObject({
      comparabilityTier: 'EXACT_DERIVATIVE',
      comparableCount: 8,
    });
    const sold = await status.updateStatus(user, ids[1]!, {
      status: 'SOLD',
      soldPricePence: 950000,
    });
    expect(sold).not.toHaveProperty('soldPricePence');
    expect(unpricedSale.status).toBe('SOLD');
    expect(await db.listing.findUnique({ where: { id: sold.id } })).toMatchObject({
      status: 'SOLD',
      soldPricePence: 950000,
      pricePence: 1010000,
    });
    expect(await db.listing.findUnique({ where: { id: unpricedSale.id } })).toMatchObject({
      soldPricePence: null,
    });
    const visible = await search.search(SearchRequestSchema.parse({ derivativeIds: [prefix] }));
    expect(visible.items.map(({ listingId }) => listingId)).not.toContain(sold.id);

    expect(await detail.priceAssessment(user, id)).toMatchObject({
      comparabilityTier: 'EXACT_DERIVATIVE',
      comparableCount: 8,
    });
    const snapshot = () =>
      db.listing.findMany({ where: { id: { in: ids } }, orderBy: { id: 'asc' } });
    const before = await snapshot();
    const low = await vehicles.simulatePrice(user, id, { candidatePricePence: 900000 });
    const high = await vehicles.simulatePrice(user, id, { candidatePricePence: 1200000 });
    expect(low.assessment.assessment).toBe('GREAT_PRICE');
    expect(high.assessment.assessment).toBe('HIGH_PRICE');
    expect(low.recommendedPricePence).toBe(1040000);
    expect(high.recommendedPricePence).toBe(low.recommendedPricePence);
    expect(await snapshot()).toEqual(before);
    await expect(
      vehicles.simulatePrice({ ...user, id: 'stranger' }, id, {
        candidatePricePence: 1000000,
      }),
    ).rejects.toMatchObject({ status: 403 });

    const broader = `${prefix}-broader`;
    await db.derivative.create({
      data: {
        id: broader,
        generationId: prefix,
        name: 'Another derivative',
        bodyStyle: 'COUPE',
        fuel: 'PETROL',
        drivetrain: 'RWD',
        status: 'APPROVED',
      },
    });
    try {
      const reassigned = exact.slice(0, 6);
      await db.vehicle.updateMany({
        where: { id: { in: reassigned } },
        data: { derivativeId: broader },
      });
      expect(await detail.priceAssessment(user, id)).toMatchObject({
        comparabilityTier: 'SAME_GENERATION',
        comparableCount: 8,
      });
      await db.vehicle.updateMany({
        where: { id: { in: reassigned } },
        data: { derivativeId: `${prefix}-other` },
      });
      expect(await detail.priceAssessment(user, id)).toMatchObject({
        comparabilityTier: 'SAME_MODEL',
        comparableCount: 9,
      });
      // The sold comparable moves outside the year window, and the other
      // generation's remaining cars move just beyond the mileage window.
      await db.vehicle.update({
        where: { id: sold.vehicleId },
        data: { firstRegisteredAt: new Date('2019-01-01') },
      });
      await db.vehicle.updateMany({
        where: { derivativeId: `${prefix}-other`, id: { not: sold.vehicleId } },
        data: { mileageMiles: 36801 },
      });
      const sparse = await detail.priceAssessment(user, id);
      expect(sparse).toEqual({
        assessment: 'INSUFFICIENT_DATA',
        comparabilityTier: 'SAME_MODEL',
        comparableCount: 2,
      });
      expect(await vehicles.simulatePrice(user, id, { candidatePricePence: 1000000 })).toEqual({
        assessment: sparse,
        recommendedPricePence: null,
      });
    } finally {
      await db.vehicle.updateMany({
        where: { derivativeId: broader },
        data: { derivativeId: prefix },
      });
      await db.derivative.delete({ where: { id: broader } });
    }
  });
});
