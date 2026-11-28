import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { db } from '@vehicles-marketplace/db';
import { LocalStorageService } from '@vehicles-marketplace/storage';
import {
  CompareQuerySchema,
  CompareResponseSchema,
  CompareVerdictRequestSchema,
} from '@vehicles-marketplace/validation';
import { compareSuperlatives } from '@vehicles-marketplace/utils';
import type { AiSearchProvider } from '../ai-search/ai-search.provider';
import { PricingService } from '../pricing/pricing.service';
import { SearchService } from '../search/search.service';
import { CompareController } from './compare.controller';
import { CompareService } from './compare.service';

describe('comparison request validation', () => {
  it('accepts ordered sets of 2–5 distinct IDs and paired query coordinates', () => {
    expect(
      CompareQuerySchema.parse({ listingIds: 'b,a', originLatitude: '51.5', originLongitude: '0' }),
    ).toEqual({ listingIds: 'b,a', originLatitude: 51.5, originLongitude: 0 });
    for (const invalid of ['a', 'a,a', 'a,b,c,d,e,f', ',b', 'a,private listing']) {
      expect(CompareQuerySchema.safeParse({ listingIds: invalid }).success).toBe(false);
      expect(
        CompareVerdictRequestSchema.safeParse({ listingIds: invalid.split(',') }).success,
      ).toBe(false);
    }
    expect(CompareQuerySchema.safeParse({ listingIds: 'a,b', originLatitude: 0 }).success).toBe(
      false,
    );
    expect(
      CompareQuerySchema.safeParse({ listingIds: 'a,b', originLatitude: '', originLongitude: '0' })
        .success,
    ).toBe(false);
  });
});

describe.skipIf(process.env.API_TEST_HAS_REAL_DB !== 'true')(
  'comparison with real Postgres',
  () => {
    const prefix = 'test-plan18';
    const ids = Array.from({ length: 6 }, (_, i) => `${prefix}-${i}`);
    const best = ids[0]!;
    const alternative = ids[1]!;
    const paused = ids[5]!;
    const call = vi.fn();
    const storage = new LocalStorageService({
      uploadRoot: '.data/test-compare',
      publicUploadUrl: 'https://photos.example',
    });
    const controller = new CompareController(
      new CompareService(
        storage,
        { call } as unknown as AiSearchProvider,
        new PricingService(new SearchService(storage)),
      ),
    );

    beforeAll(async () => {
      await db.user.create({
        data: { id: prefix, displayName: 'Comparison Seller', email: `${prefix}@example.com` },
      });
      await db.make.create({ data: { id: prefix, name: 'Fixture Make' } });
      await db.model.create({ data: { id: prefix, name: 'Fixture Model', makeId: prefix } });
      await db.generation.create({
        data: { id: prefix, modelId: prefix, code: 'G1', productionStartYear: 2018 },
      });
      await db.derivative.createMany({
        data: [
          {
            id: best,
            generationId: prefix,
            name: 'Strongest',
            status: 'APPROVED',
            bodyStyle: 'ESTATE',
            fuel: 'HYBRID',
            drivetrain: 'AWD',
            powerBhp: 240,
            zeroToSixtyTwoSeconds: 5.1,
            combinedMpg: 62.5,
            insuranceGroup: 11,
            bootCapacityLitres: 520,
            heightMm: 1580,
            seats: 5,
          },
          {
            id: alternative,
            generationId: prefix,
            name: 'Alternative',
            status: 'APPROVED',
            bodyStyle: 'ESTATE',
            fuel: 'PETROL',
            drivetrain: 'FWD',
            powerBhp: 150,
            zeroToSixtyTwoSeconds: 8.5,
            combinedMpg: 39.4,
            insuranceGroup: 18,
            seats: 5,
          },
        ],
      });
      await db.vehicle.createMany({
        data: ids.map((id, i) => ({
          id,
          ownerId: prefix,
          derivativeId: i === 0 ? best : alternative,
          registration: 'AB12CDE',
          mileageMiles: i === 0 ? 12_000 : 30_000 + 100 * i,
          ownersCount: i === 0 ? 1 : 3,
          firstRegisteredAt: new Date(i === 0 ? '2023-06-01' : '2020-04-01'),
          serviceHistoryType: i === 0 ? 'FULL' : 'PARTIAL',
          dvlaMotStatus: 'Valid',
          dvlaMotExpiryDate: new Date(i === 0 ? '2027-05-01' : '2027-01-01'),
        })),
      });
      await db.listing.createMany({
        data: ids.map((id, i) => ({
          id,
          vehicleId: id,
          sellerId: prefix,
          status: id === paused ? 'PAUSED' : i === 2 ? 'RESERVED' : 'LIVE',
          pricePence: 1_000_000 + i * 100_000,
          latitude: 51.5,
          longitude: -0.1,
          sellerPostcode: 'SW1A 1AA',
          locationPostcodeArea: 'SW',
          description: 'Long listing description',
        })),
      });
      await db.equipment.create({
        data: { id: prefix, name: 'Heated seats', category: 'Comfort' },
      });
      await db.vehicleEquipment.create({
        data: { id: prefix, vehicleId: best, equipmentId: prefix },
      });
      await db.media.create({
        data: {
          id: prefix,
          listingId: best,
          status: 'DONE',
          category: 'EXTERIOR',
          originalPath: 'original.jpg',
          thumbnailPath: 'thumbnail.jpg',
        },
      });
    });

    afterAll(async () => {
      await db.media.deleteMany({ where: { listingId: { in: ids } } });
      await db.vehicleEquipment.deleteMany({ where: { vehicleId: { in: ids } } });
      await db.equipment.deleteMany({ where: { id: prefix } });
      await db.listing.deleteMany({ where: { id: { in: ids } } });
      await db.vehicle.deleteMany({ where: { id: { in: ids } } });
      await db.derivative.deleteMany({ where: { generationId: prefix } });
      await db.generation.deleteMany({ where: { id: prefix } });
      await db.model.deleteMany({ where: { id: prefix } });
      await db.make.deleteMany({ where: { id: prefix } });
      await db.user.deleteMany({ where: { id: prefix } });
    });

    it('returns 2–5 vehicles in input order with comparison fields, no heavy detail or private fields', async () => {
      for (let count = 2; count <= 5; count++) {
        const requested = ids.slice(0, count).reverse();
        const query = CompareQuerySchema.parse({
          listingIds: requested.join(','),
          originLatitude: '51.5',
          originLongitude: '0',
        });
        const response = await controller.compare(query);
        expect(CompareResponseSchema.safeParse(response).success).toBe(true);
        expect(response.vehicles.map((v) => v.listingId)).toEqual(requested);
        const vehicle = response.vehicles.at(-1)!;
        expect(vehicle).toMatchObject({
          listingId: best,
          title: 'Fixture Make Strongest',
          pricePence: 1_000_000,
          firstRegisteredAt: '2023-06-01',
          mileageMiles: 12_000,
          thumbnailUrl: 'https://photos.example/thumbnail.jpg',
          specification: {
            zeroToSixtyTwoSeconds: 5.1,
            combinedMpg: 62.5,
            bootCapacityLitres: 520,
            lengthMm: null,
          },
          equipment: [{ name: 'Heated seats', source: 'SELLER_DECLARED' }],
          history: { serviceHistoryType: 'FULL', motExpiryDate: '2027-05-01' },
          seller: { displayName: 'Comparison Seller' },
        });
        expect(vehicle.distanceMiles).toBeCloseTo(4.3, 1);
        expect(JSON.stringify(response)).not.toMatch(
          /priceHistory|motHistory|aiSummary|SW1A 1AA|AB12CDE|Long listing description/,
        );
        expect(response.vehicles.at(-2)?.priceAssessment?.comparableCount).toBe(3);
      }
    });

    it('omits unavailable cars from GET and requires all requested cars before any AI call', async () => {
      const query = CompareQuerySchema.parse({ listingIds: `${best},${paused}` });
      const response = await controller.compare(query);
      expect(response.vehicles.map((v) => v.listingId)).toEqual([best]);
      expect(response.vehicles[0]?.distanceMiles).toBeNull();
      call.mockClear();
      await expect(controller.verdict({ listingIds: [best, paused] })).rejects.toMatchObject({
        status: 404,
      });
      expect(call).not.toHaveBeenCalled();
    });

    it('computes the awards from real data and renders only the winning car’s recorded facts', async () => {
      const award = {
        bestPerformance: [best],
        mostEconomical: [best],
        lowestMileage: [best],
        bestValue: [best],
      };
      call.mockResolvedValueOnce({
        listingId: best,
        factIds: ['power', 'hallucinated 999 bhp', '__proto__', 'economy', 'power'],
      });
      const { vehicles } = await controller.compare({ listingIds: `${alternative},${best}` });
      expect(compareSuperlatives(vehicles)).toEqual(award);
      const verdict = controller.verdict({ listingIds: [alternative, best] });
      await expect(verdict).resolves.toEqual({
        deterministic: award,
        bestOverall: {
          listingId: best,
          reasoning: 'Catalogue power is 240 bhp. Catalogue combined economy is 62.5 mpg (UK).',
        },
      });
      expect(call.mock.lastCall?.[4]?.candidates).toMatchObject([
        { listingId: alternative, facts: { power: 'Catalogue power is 150 bhp.' } },
        {
          listingId: best,
          facts: {
            power: 'Catalogue power is 240 bhp.',
            economy: 'Catalogue combined economy is 62.5 mpg (UK).',
          },
        },
      ]);

      const [other, winner] = vehicles;
      expect(
        compareSuperlatives([
          other!,
          {
            ...winner!,
            specification: {
              ...winner!.specification,
              combinedMpg: null,
              zeroToSixtyTwoSeconds: 8.5,
            },
          },
        ]),
      ).toMatchObject({ bestPerformance: [alternative, best], mostEconomical: [] });

      call.mockResolvedValueOnce({ listingId: 'unselected', factIds: ['price'] });
      await expect(controller.verdict({ listingIds: [alternative, best] })).rejects.toMatchObject({
        status: 503,
      });
    });
  },
);
