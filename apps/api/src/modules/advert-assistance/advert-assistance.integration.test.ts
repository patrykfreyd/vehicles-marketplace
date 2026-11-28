import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import type { Queue } from 'bullmq';
import Redis from 'ioredis';
import { loadEnv, type Env } from '@vehicles-marketplace/config';
import { db } from '@vehicles-marketplace/db';
import type { StorageService } from '@vehicles-marketplace/storage';
import type { CurrentUser } from '@vehicles-marketplace/validation';
import { VehicleAi } from '@vehicles-marketplace/vehicle-intelligence';
import { FakePostcodeGeocoder } from '../listings/geocoding/postcode-geocoder.fake';
import { ListingsService } from '../listings/listings.service';
import type { ImageProcessingJobData } from '../media/media.constants';
import { MediaService } from '../media/media.service';
import { VehiclesService } from '../vehicles/vehicles.service';
import { AdvertAssistanceService } from './advert-assistance.service';

const enabled = process.env.API_TEST_HAS_REAL_DB === 'true' && Boolean(process.env.REDIS_URL);

describe.skipIf(!enabled)('Advert assistance with Postgres and Redis', () => {
  const id = `test-advert21-${Date.now()}`;
  const owner: CurrentUser = {
    id,
    displayName: 'Seller',
    email: `${id}@example.com`,
    emailVerified: true,
    isAdmin: false,
  };
  const admin = { ...owner, id: `${id}-admin`, isAdmin: true };
  const rateKey = (user: CurrentUser) => `ADVERT_GENERATION:${user.id}:${id}`;
  const photos = [
    'EXTERIOR',
    'EXTERIOR',
    'EXTERIOR',
    'EXTERIOR',
    'INTERIOR',
    'INTERIOR',
    'ENGINE',
    'BOOT',
  ] as const;
  const photoId = (index: number) => `${id}-photo-${index}`;
  let redis: Redis;
  let assistance: AdvertAssistanceService;
  let media: MediaService;
  const download = vi.fn(async (path: string) => Buffer.from(path));

  beforeAll(async () => {
    redis = new Redis(process.env.REDIS_URL!);
    const config = new ConfigService<Env, true>(
      loadEnv({
        ...process.env,
        APP_ENV: 'test',
        AUTH_SECRET: 'advert-assistance-test',
        OPENAI_API_KEY: '',
      }),
    );
    const storage: StorageService = {
      download,
      upload: async (_file, path) => ({ path, url: `https://storage.example/${path}` }),
      delete: async () => {},
      getUrl: (path) => `https://storage.example/${path}`,
    };
    const listings = new ListingsService(new VehiclesService(), new FakePostcodeGeocoder());
    media = new MediaService(listings, {} as Queue<ImageProcessingJobData>, storage);
    assistance = new AdvertAssistanceService(listings, media, redis, storage, config);
    await db.user.create({ data: { id, displayName: owner.displayName, email: owner.email } });
    await db.make.create({ data: { id, name: 'Example Make' } });
    await db.model.create({ data: { id, makeId: id, name: 'Example Model' } });
    await db.generation.create({
      data: { id, modelId: id, code: 'E21', productionStartYear: 2018 },
    });
    await db.derivative.create({
      data: {
        id,
        generationId: id,
        name: 'Example Model 2.0',
        status: 'APPROVED',
        bodyStyle: 'SALOON',
        fuel: 'PETROL',
        drivetrain: 'RWD',
      },
    });
    await db.equipment.createMany({
      data: [
        { id, name: 'Heated front seats', category: 'Comfort' },
        { id: `${id}-unverified`, name: 'Carbon ceramic brakes', category: 'Performance' },
      ],
    });
    await db.vehicle.create({
      data: {
        id,
        ownerId: id,
        registration: 'EX20XYZ',
        derivativeId: id,
        mileageMiles: 42_000,
        firstRegisteredAt: new Date('2020-04-01'),
        serviceHistoryType: 'PARTIAL',
        recentMaintenanceNotes: 'Oil and filter changed in June',
        keysCount: 2,
        equipment: {
          create: [
            { id, equipmentId: id },
            { id: `${id}-unverified`, equipmentId: `${id}-unverified`, source: 'AI_DETECTED' },
          ],
        },
      },
    });
    await db.listing.create({
      data: {
        id,
        vehicleId: id,
        sellerId: id,
        title: 'Seller title',
        description: 'Seller description',
        pricePence: 1_400_000,
        wizardStep: 'review',
        wizardMileageSet: true,
        media: {
          create: photos.map((category, index) => ({
            id: photoId(index),
            category,
            status: 'DONE',
            position: index,
            originalPath: `${photoId(index)}.jpg`,
            thumbnailPath: `${photoId(index)}.webp`,
          })),
        },
      },
    });
  }, 20_000);

  afterEach(async () => {
    vi.restoreAllMocks();
    await redis.del(rateKey(owner), rateKey(admin));
  });

  afterAll(async () => {
    redis?.disconnect();
    await db.listing.deleteMany({ where: { id } });
    await db.vehicle.deleteMany({ where: { id } });
    await db.equipment.deleteMany({ where: { id: { in: [id, `${id}-unverified`] } } });
    await db.derivative.deleteMany({ where: { id } });
    await db.generation.deleteMany({ where: { id } });
    await db.model.deleteMany({ where: { id } });
    await db.make.deleteMany({ where: { id } });
    await db.user.deleteMany({ where: { id } });
  });

  it('renders only approved facts and leaves the saved advert intact', async () => {
    const selection = vi.spyOn(VehicleAi.prototype, 'selectAdvert').mockResolvedValueOnce({
      titleId: 'Immaculate one-owner car',
      factIds: [
        'equipment0',
        'Panoramic roof',
        'Immaculate condition',
        'Full service history',
        '__proto__',
        'equipment0',
      ],
    });
    const advert = await assistance.generate(owner, id, false);
    expect(advert.title).toBe('Example Make Example Model 2.0');
    expect(advert.description).toContain('Equipment: Heated front seats');
    expect(advert.description).toContain('Seller-declared service history: partial');
    expect(advert.description).toContain('Oil and filter changed in June');
    expect(advert.description).not.toMatch(
      /panoramic roof|immaculate|full service history|carbon ceramic brakes|EX20XYZ|Seller description/i,
    );
    expect(JSON.stringify(selection.mock.calls)).not.toMatch(
      /carbon ceramic brakes|EX20XYZ|Seller description/i,
    );
    expect(await db.listing.findUniqueOrThrow({ where: { id } })).toMatchObject({
      title: 'Seller title',
      description: 'Seller description',
      lastGeneratedAdvert: advert,
    });
  });

  it('matches the 92/100 checklist and deducts for missing photo coverage', async () => {
    expect(await assistance.completeness(owner, id)).toEqual({
      score: 92,
      items: [
        { field: 'mileage', status: 'OK' },
        { field: 'serviceHistory', status: 'OK' },
        { field: 'specification', status: 'OK' },
        { field: 'recentMaintenance', status: 'OK' },
        { field: 'keysCount', status: 'OK' },
        { field: 'tyreCondition', status: 'WARNING', message: 'Tyre condition missing' },
        { field: 'conditionNotes', status: 'WARNING', message: 'Cosmetic condition missing' },
      ],
    });
    try {
      await db.media.update({ where: { id: photoId(7) }, data: { category: 'OTHER' } });
      expect(await assistance.completeness(owner, id)).toMatchObject({ score: 90 });
      expect((await assistance.completeness(owner, id)).items).toContainEqual({
        field: 'bootPhoto',
        status: 'WARNING',
        message: 'Boot photo missing',
      });
    } finally {
      await db.media.update({ where: { id: photoId(7) }, data: { category: 'BOOT' } });
    }
  });

  it('applies a real suggestion and preserves one cover after concurrent manual changes', async () => {
    expect(await assistance.suggestCover(owner, id)).toEqual({ coverMediaId: photoId(0) });
    expect(await media.setCover(owner, photoId(4))).toMatchObject({
      id: photoId(4),
      isCoverPhoto: true,
    });
    expect(await db.media.count({ where: { listingId: id, isCoverPhoto: true } })).toBe(1);

    download.mockClear();
    let resume!: () => void;
    const paused = new Promise<void>((resolve) => {
      resume = resolve;
    });
    download.mockImplementationOnce(async (path) => {
      await paused;
      return Buffer.from(path);
    });
    const suggestion = assistance.suggestCover(owner, id);
    const rejected = expect(suggestion).rejects.toMatchObject({ status: 409 });
    try {
      await vi.waitFor(() => expect(download).toHaveBeenCalled());
      await Promise.all([media.setCover(owner, photoId(2)), media.setCover(owner, photoId(3))]);
    } finally {
      resume();
    }
    await rejected;
    const covers = await db.media.findMany({ where: { listingId: id, isCoverPhoto: true } });
    expect(covers).toHaveLength(1);
    expect([photoId(2), photoId(3)]).toContain(covers[0]?.id);
    await expect(
      db.media.update({ where: { id: photoId(4) }, data: { isCoverPhoto: true } }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('shares an atomic 20-call limit across generation and regeneration for each user and listing', async () => {
    const selection = vi.spyOn(VehicleAi.prototype, 'selectAdvert');
    const results = await Promise.allSettled(
      Array.from({ length: 21 }, (_, i) => assistance.generate(owner, id, i % 2 === 0)),
    );
    const denied = results.filter((result) => result.status === 'rejected');
    expect(selection).toHaveBeenCalledTimes(20);
    expect(denied).toHaveLength(1);
    expect(denied[0]?.reason).toMatchObject({
      status: 429,
      message: expect.stringContaining('20 advert generations'),
    });
    await expect(assistance.generate(admin, id, true)).resolves.toHaveProperty('title');
  }, 20_000);
});
