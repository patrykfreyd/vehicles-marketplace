import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db } from '@vehicles-marketplace/db';
import Redis from 'ioredis';
import { LocalStorageService } from '@vehicles-marketplace/storage';
import { DiscoverResponseSchema } from '@vehicles-marketplace/validation';
import { SearchService } from '../search/search.service';
import { PricingService } from '../pricing/pricing.service';
import { DiscoverService } from './discover.service';
import { PersonalizationService } from './personalization.service';

const enabled = process.env.API_TEST_HAS_REAL_DB === 'true' && Boolean(process.env.REDIS_URL);
describe.skipIf(!enabled)('Discover with real Postgres and Redis', () => {
  const prefix = `test-discover16-${Date.now()}`;
  let service: DiscoverService;
  let redis: Redis;
  const cursors: string[] = [];
  beforeAll(async () => {
    redis = new Redis(process.env.REDIS_URL!);
    const storage = new LocalStorageService({
      uploadRoot: '.data/discover-test',
      publicUploadUrl: 'https://photos.example',
    });
    const search = new SearchService(storage);
    service = new DiscoverService(
      search,
      redis,
      storage,
      new PricingService(search),
      new PersonalizationService(),
    );
    await db.user.create({ data: { id: prefix, email: `${prefix}@example.com` } });
    await db.make.create({ data: { id: prefix, name: 'Discover Make' } });
    await db.model.create({ data: { id: prefix, makeId: prefix, name: 'Discover Model' } });
    await db.generation.create({
      data: { id: prefix, modelId: prefix, code: 'D16', productionStartYear: 2020 },
    });
    for (const suffix of ['a', 'b', 'hidden'])
      await db.derivative.create({
        data: {
          id: `${prefix}-${suffix}`,
          generationId: prefix,
          name: suffix,
          bodyStyle: 'COUPE',
          fuel: 'PETROL',
          drivetrain: 'RWD',
          status: suffix === 'hidden' ? 'AI_DRAFT' : 'APPROVED',
        },
      });
    for (let i = 0; i < 34; i++) {
      const id = `${prefix}-${i}`;
      await db.vehicle.create({
        data: {
          id,
          ownerId: prefix,
          registration: 'AB12CDE',
          mileageMiles: 30000,
          firstRegisteredAt: new Date('2021-01-01'),
          derivativeId: `${prefix}-${i === 33 ? 'hidden' : i % 2 ? 'a' : 'b'}`,
        },
      });
      await db.listing.create({
        data: {
          id,
          vehicleId: id,
          sellerId: prefix,
          status: i === 32 ? 'PAUSED' : 'LIVE',
          pricePence: 1000000,
          publishedAt: new Date(Date.now() - i * 1000),
          latitude: 51.5,
          longitude: -0.1,
        },
      });
      await db.media.create({
        data: {
          id,
          listingId: id,
          category: 'EXTERIOR',
          status: 'DONE',
          originalPath: 'original.jpg',
          mediumPath: 'medium.webp',
          thumbnailPath: 'thumb.webp',
        },
      });
      if (i < 3) {
        await db.listingPriceHistory.createMany({
          data: [
            {
              id: `${id}-old`,
              listingId: id,
              pricePence: 1000000 + (3 - i) * 100000,
              changedAt: new Date(Date.now() - 30 * 86400000),
            },
            {
              id: `${id}-new`,
              listingId: id,
              pricePence: 1000000,
              changedAt: new Date(Date.now() - (i === 2 ? 20 : 1) * 86400000),
            },
          ],
        });
      }
    }
  }, 60000);
  afterAll(async () => {
    if (redis) {
      if (cursors.length) await redis.del(...cursors.map((c) => `DISCOVER:${c}`));
      redis.disconnect();
    }
    await db.like.deleteMany({ where: { userId: prefix } });
    await db.watchlist.deleteMany({ where: { userId: prefix } });
    await db.media.deleteMany({ where: { listingId: { startsWith: prefix } } });
    await db.listingPriceHistory.deleteMany({ where: { listingId: { startsWith: prefix } } });
    await db.listing.deleteMany({ where: { sellerId: prefix } });
    await db.vehicle.deleteMany({ where: { ownerId: prefix } });
    await db.derivative.deleteMany({ where: { generationId: prefix } });
    await db.generation.deleteMany({ where: { id: prefix } });
    await db.model.deleteMany({ where: { id: prefix } });
    await db.make.deleteMany({ where: { id: prefix } });
    await db.user.deleteMany({ where: { id: prefix } });
  });
  it('returns more than 30 diverse real listings, processed photos, and safe visibility across cursors', async () => {
    const found: string[] = [];
    let cursor: string | undefined;
    do {
      const page = DiscoverResponseSchema.parse(await service.feed({ tab: 'FOR_YOU', cursor }));
      found.push(...page.items.map((i) => i.listingId));
      cursor = page.nextCursor ?? undefined;
      if (cursor) cursors.push(cursor);
      for (const item of page.items.filter((i) => i.listingId.startsWith(prefix)))
        expect(page.cards[item.listingId]?.media[0]?.mediumUrl).toContain('medium.webp');
    } while (cursor);
    expect(found.filter((id) => id.startsWith(prefix))).toHaveLength(32);
    expect(new Set(found).size).toBe(found.length);
    expect(found).not.toContain(`${prefix}-32`);
    expect(found).not.toContain(`${prefix}-33`);
  }, 60000);
  it('ranks recent decreases by amount and excludes old decreases', async () => {
    const page = await service.feed({ tab: 'PRICE_DROPS' });
    if (page.nextCursor) cursors.push(page.nextCursor);
    const ids = page.items.filter((i) => i.listingId.startsWith(prefix)).map((i) => i.listingId);
    expect(ids).toEqual([`${prefix}-0`, `${prefix}-1`]);
  });
  it('persists idempotent actions in the tables Plan 17 will read', async () => {
    const id = `${prefix}-0`;
    const likes = await Promise.all([
      service.save(prefix, id, 'like', true),
      service.save(prefix, id, 'like', true),
    ]);
    expect(likes).toEqual([
      { liked: true, watched: false },
      { liked: true, watched: false },
    ]);
    const watches = await Promise.all([
      service.save(prefix, id, 'watch', true),
      service.save(prefix, id, 'watch', true),
    ]);
    expect(watches).toEqual([
      { liked: true, watched: true },
      { liked: true, watched: true },
    ]);
    expect(await db.like.count({ where: { userId: prefix, listingId: id } })).toBe(1);
    expect(await db.watchlist.count({ where: { userId: prefix, listingId: id } })).toBe(1);
    expect((await service.savedStates(prefix, [id])).states[id]).toEqual({
      liked: true,
      watched: true,
    });
    expect((await service.savedStates('someone-else', [id])).states[id]).toEqual({
      liked: false,
      watched: false,
    });
    await service.save(prefix, id, 'like', false);
    await service.save(prefix, id, 'like', false);
    expect((await service.savedStates(prefix, [id])).states[id]).toEqual({
      liked: false,
      watched: true,
    });
  });
});
