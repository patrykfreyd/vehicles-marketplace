import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, type Prisma } from '@vehicles-marketplace/db';
import { LocalStorageService } from '@vehicles-marketplace/storage';
import { AnalyticsReportQuerySchema } from '@vehicles-marketplace/validation';
import { AnalyticsReportsService } from './analytics-reports.service';
import { AnalyticsDailyService } from './analytics-daily.service';
import { SearchService } from '../search/search.service';

describe.skipIf(process.env.API_TEST_HAS_REAL_DB !== 'true')('Admin reports with Postgres', () => {
  const key = 'fixture-analytics-28';
  const now = new Date('2025-07-20T12:00:00Z');
  const occurredAt = new Date('2025-07-19T12:00:00Z');
  const search = new SearchService(
    new LocalStorageService({
      uploadRoot: '.data/test-analytics',
      publicUploadUrl: 'https://photos.example',
    }),
  );
  const report = new AnalyticsReportsService(db, search);
  const query = AnalyticsReportQuerySchema.parse({});

  beforeAll(async () => {
    await db.user.create({ data: { id: key, email: `${key}@example.com`, displayName: 'Seller' } });
    await db.make.create({ data: { id: key, name: 'Fixture Make' } });
    await db.model.create({ data: { id: key, name: 'Fixture Model', makeId: key } });
    await db.generation.create({
      data: { id: key, modelId: key, code: 'G80', productionStartYear: 2021 },
    });
    await db.derivative.create({
      data: {
        id: key,
        generationId: key,
        name: 'Fixture Model Competition',
        status: 'APPROVED',
        bodyStyle: 'SALOON',
        fuel: 'PETROL',
        drivetrain: 'RWD',
        transmissions: ['MANUAL'],
      },
    });
    await db.manufacturerColour.createMany({
      data: [
        { id: `${key}-green`, makeId: key, name: 'Isle of Man Green', family: 'GREEN' },
        { id: `${key}-grey`, makeId: key, name: 'Nardo Grey', family: 'GREY' },
      ],
    });
    await db.vehicle.create({
      data: {
        id: key,
        ownerId: key,
        registration: 'AB12CDE',
        mileageMiles: 12000,
        derivativeId: key,
        manufacturerColourId: `${key}-grey`,
      },
    });
    await db.listing.create({
      data: {
        id: key,
        sellerId: key,
        vehicleId: key,
        status: 'LIVE',
        pricePence: 3500000,
        publishedAt: new Date('2025-07-01T00:00:00Z'),
        locationPostcodeArea: 'SW',
      },
    });
  });

  afterAll(async () => {
    await db.catalogueMetricsDaily.deleteMany({ where: { id: { startsWith: key } } });
    await db.analyticsEvent.deleteMany({ where: { id: { startsWith: key } } });
    await db.listing.deleteMany({ where: { id: key } });
    await db.vehicle.deleteMany({ where: { id: key } });
    await db.manufacturerColour.deleteMany({ where: { makeId: key } });
    await db.derivative.deleteMany({ where: { id: key } });
    await db.generation.deleteMany({ where: { id: key } });
    await db.model.deleteMany({ where: { id: key } });
    await db.make.deleteMany({ where: { id: key } });
    await db.user.deleteMany({ where: { id: key } });
  });

  it('rolls catalogue totals up to make, model and generation for the daily dashboard', async () => {
    await db.catalogueMetricsDaily.createMany({
      data: [
        {
          id: `${key}-make`,
          date: occurredAt,
          makeId: key,
          hierarchyKey: JSON.stringify([key, null, null]),
          pageViews: 2,
          searchAppearances: 0,
        },
        {
          id: `${key}-generation`,
          date: occurredAt,
          makeId: key,
          modelId: key,
          generationId: key,
          hierarchyKey: JSON.stringify([key, key, key]),
          pageViews: 3,
          searchAppearances: 4,
        },
      ],
    });
    const result = await new AnalyticsDailyService(db).report(query, now);
    expect(result.catalogue).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ level: 'make', makeId: key, pageViews: 5, searchAppearances: 4 }),
        expect.objectContaining({
          level: 'model',
          modelId: key,
          pageViews: 3,
          searchAppearances: 4,
        }),
        expect.objectContaining({
          level: 'generation',
          generationId: key,
          label: 'Fixture Make Fixture Model G80',
        }),
      ]),
    );
  });

  it('ranks repeated misses and removes searches that now have live inventory', async () => {
    const criteria = [
      { generationIds: [key], transmission: ['MANUAL'], manufacturerColourIds: [`${key}-green`] },
      { generationIds: [key], maxPricePence: 2000000 },
      { generationIds: [key], manufacturerColourIds: [`${key}-grey`], maxPricePence: 3000000 },
      { generationIds: [key], transmission: ['MANUAL'], manufacturerColourIds: [`${key}-grey`] },
    ];
    const misses = (
      fields: Prisma.InputJsonObject,
      count: number,
      group: string,
      date = occurredAt,
    ) =>
      Array.from({ length: count }, (_, i) => ({
        id: `${key}-miss-${group}-${i}`,
        eventName: 'SEARCH_ZERO_RESULTS',
        searchId: `${key}-${group}-${i}`,
        sessionId: key,
        generationId: key,
        platform: 'web',
        occurredAt: date,
        properties: { criteria: fields, total: 0 },
      }));
    await db.analyticsEvent.createMany({
      data: [
        ...criteria.flatMap((filters, i) => misses(filters, [4, 3, 2, 5][i]!, String(i))),
        ...misses(criteria[0]!, 1, 'old', new Date('2025-03-01T00:00:00Z')),
        ...misses({ generationIds: [key], minMileage: 100000 }, 1, 'one-off'),
      ],
    });
    const data = await report.demandGap({ ...query, dimension: 'generation', value: key }, now);
    expect(
      data.items.map(({ searchCount, availableListings }) => [searchCount, availableListings]),
    ).toEqual([
      [4, 0],
      [3, 0],
      [2, 0],
    ]);
    expect(data.items[0]?.filters.join(' ')).toContain('green');

    await db.listing.update({ where: { id: key }, data: { status: 'RESERVED' } });
    expect((await report.demandGap(query, now)).items[0]?.searchCount).toBe(5);
    await db.listing.update({ where: { id: key }, data: { status: 'LIVE' } });
  });

  it('counts ordered visitor, search, view and enquiry stages once per campaign visitor', async () => {
    const sessionEvents = (session: string, events: string[], date = occurredAt) =>
      events.map((eventName, i) => ({
        id: `${key}-journey-${session}-${i}`,
        eventName,
        sessionId: `${key}-${session}`,
        anonymousId: `${key}-${session === 'repeat' ? 'first' : session}`,
        occurredAt: new Date(date.getTime() + i * 1000),
        platform: 'web',
        listingId: i > 1 ? key : null,
        ...(i === 0 && { campaign: 'winter', source: 'google', medium: 'cpc' }),
      }));
    const ordered = [
      'SESSION_STARTED',
      'SEARCH_PERFORMED',
      'LISTING_VIEW',
      'WATCHLIST_ADD',
      'MESSAGE_STARTED',
      'VIEWING_REQUESTED',
    ];
    await db.analyticsEvent.createMany({
      data: [
        ...sessionEvents('first', ordered),
        ...sessionEvents('repeat', ordered),
        ...sessionEvents('out-of-order', [
          'SESSION_STARTED',
          'MESSAGE_STARTED',
          'SEARCH_PERFORMED',
          'LISTING_VIEW',
        ]),
        ...sessionEvents('old', ordered, new Date('2025-03-01T00:00:00Z')),
        ...sessionEvents('revoked', ordered).map((event, i) => ({
          ...event,
          properties: { marketingConsent: i === 0 },
        })),
      ],
    });
    expect((await report.attribution(query, now)).items).toEqual([
      {
        campaign: 'winter',
        source: 'google',
        medium: 'cpc',
        visitors: 3,
        searched: 2,
        viewed: 2,
        watchlisted: 1,
        enquired: 1,
        requestedViewing: 1,
      },
    ]);
    expect(
      (await report.attribution({ ...query, dimension: 'region', value: 'SW' }, now)).items[0],
    ).toMatchObject({
      visitors: 2,
      searched: 2,
      viewed: 2,
      enquired: 1,
    });
  });
});
