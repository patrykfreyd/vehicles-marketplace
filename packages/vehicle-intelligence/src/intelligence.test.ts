import { describe, expect, it, vi, beforeEach } from 'vitest';
import { mileageConsistency, listingFacts } from './facts';
import { assessComparablePrices } from './pricing';
import {
  FakeDvsaMotClient,
  HttpDvsaMotClient,
  MOT_FIXTURE,
  parseMotResponse,
  createDvsaClient,
} from './dvsa';
import { VehicleAi } from './ai';

const { find, complete } = vi.hoisted(() => ({ find: vi.fn(), complete: vi.fn() }));
vi.mock('@vehicles-marketplace/db', () => ({ db: { listing: { findUniqueOrThrow: find } } }));
vi.mock('openai', () => ({
  default: class {
    chat = { completions: { create: complete } };
  },
}));
beforeEach(() => vi.clearAllMocks());
describe('Pricing and odometer evidence', () => {
  it('uses inclusive quartile boundaries and handles ties', () => {
    const asks = (prices: number[]) => prices.map((pricePence) => ({ pricePence, sold: false }));
    const prices = asks([500, 100, 300, 400, 200]);
    expect(assessComparablePrices(199, prices).assessment.assessment).toBe('GREAT_PRICE');
    expect(assessComparablePrices(200, prices).assessment.assessment).toBe('GOOD_PRICE');
    expect(assessComparablePrices(300, prices).assessment.assessment).toBe('FAIR_PRICE');
    expect(assessComparablePrices(400, prices).assessment.assessment).toBe('FAIR_PRICE');
    expect(assessComparablePrices(401, prices).assessment.assessment).toBe('HIGH_PRICE');
    expect(assessComparablePrices(100, asks([100, 100, 100])).assessment.assessment).toBe(
      'FAIR_PRICE',
    );
  });
  it('gives confirmed sales double weight while counting each listing once', () => {
    const prices = [
      { pricePence: 100, sold: true },
      { pricePence: 300, sold: false },
      { pricePence: 500, sold: false },
    ];
    expect(assessComparablePrices(200, prices, 'SAME_GENERATION')).toEqual({
      assessment: {
        assessment: 'FAIR_PRICE',
        marketRangeLowPence: 100,
        marketRangeHighPence: 350,
        comparableCount: 3,
        comparabilityTier: 'SAME_GENERATION',
      },
      recommendedPricePence: 200,
    });
    expect(assessComparablePrices(200, prices.slice(0, 2), 'SAME_MODEL')).toEqual({
      assessment: {
        assessment: 'INSUFFICIENT_DATA',
        comparableCount: 2,
        comparabilityTier: 'SAME_MODEL',
      },
      recommendedPricePence: null,
    });
  });
  it('normalizes units, sorts tests and flags decreasing mileage without claiming a clocking diagnosis', () => {
    const tests = parseMotResponse(MOT_FIXTURE);
    expect(tests[0]).toMatchObject({
      result: 'PASS',
      odometerValue: 24000,
      odometerUnit: 'MI',
      advisories: ['Front tyre worn close to legal limit'],
    });
    expect(tests[1]).toMatchObject({ result: 'FAIL', defects: ['MAJOR: Headlamp not working'] });
    expect(mileageConsistency(tests.reverse(), 32000)).toBe('NO_DECREASE_DETECTED');
    expect(mileageConsistency(tests, 20000)).toBe('DECREASE_DETECTED');
    expect(
      mileageConsistency([{ testDate: '2024', odometerValue: 16093, odometerUnit: 'KM' }], 11000),
    ).toBe('NO_DECREASE_DETECTED');
    expect(
      mileageConsistency(
        [{ testDate: '2024', odometerValue: 12000, odometerUnit: 'UNKNOWN' }],
        11000,
      ),
    ).toBe('INSUFFICIENT_DATA');
  });
});
describe('DVSA client', () => {
  const config = {
    DVSA_API_KEY: 'test-key',
    DVSA_CLIENT_ID: 'test-client',
    DVSA_CLIENT_SECRET: 'test-secret',
    DVSA_TOKEN_URL: 'https://auth.example/token',
    DVSA_SCOPE: 'scope',
    DVSA_API_BASE_URL: 'https://mot.example',
  };
  it('authenticates, caches the OAuth token, and sends both required headers', async () => {
    const request = vi.fn<typeof fetch>();
    // Each fetch returns a fresh body, just as real HTTP does.
    request
      .mockImplementationOnce(
        async () => new Response(JSON.stringify({ access_token: 'token', expires_in: 3600 })),
      )
      .mockImplementation(async () => new Response(JSON.stringify(MOT_FIXTURE)));
    const client = new HttpDvsaMotClient(config, request);
    expect(await client.lookup('ab12 cde')).toHaveLength(2);
    expect(await client.lookup('ab12 cde')).toHaveLength(2);
    expect(request).toHaveBeenCalledTimes(3);
    expect(request.mock.calls[1]).toEqual([
      'https://mot.example/v1/trade/vehicles/registration/AB12CDE',
      expect.objectContaining({
        headers: { Authorization: 'Bearer token', 'X-API-Key': 'test-key' },
      }),
    ]);
  });
  it('does not invent zero mile readings and uses fixtures only outside production', async () => {
    expect(
      parseMotResponse({
        motTests: [
          { ...MOT_FIXTURE.motTests[0], odometerValue: '', odometerResultType: 'NO_READING' },
        ],
      })[0]?.odometerValue,
    ).toBeNull();
    expect(await new FakeDvsaMotClient().lookup()).toHaveLength(2);
    expect(createDvsaClient({ ...config, DVSA_API_KEY: '', APP_ENV: 'production' })).toBeInstanceOf(
      HttpDvsaMotClient,
    );
    await expect(
      new HttpDvsaMotClient({ ...config, DVSA_API_KEY: '' }).lookup('ABC'),
    ).rejects.toThrow('not configured');
  });
  it('returns no tests for not-found, but throws on outages so cached history survives', async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ access_token: 'token', expires_in: 3600 })),
      )
      .mockResolvedValueOnce(new Response('', { status: 404 }))
      .mockResolvedValueOnce(new Response('', { status: 503 }));
    const client = new HttpDvsaMotClient(config, request);
    expect(await client.lookup('ABC')).toEqual([]);
    await expect(client.lookup('ABC')).rejects.toThrow('unavailable');
  });
});
describe('AI fact grounding and meaningful changes', () => {
  const env = {
    APP_ENV: 'test' as const,
    OPENAI_API_KEY: 'test-key',
    OPENAI_DETAIL_MODEL: 'test-model',
  };
  it.each(['FULL', 'PARTIAL', 'NONE', 'UNKNOWN'])(
    'answers service-history questions only from the %s field',
    async (history) => {
      const facts = { serviceHistory: `Seller-declared service history: ${history}.` };
      expect(await new VehicleAi(env).ask(facts, 'S58', 'Does it have full service history?')).toBe(
        facts.serviceHistory,
      );
      expect(complete).not.toHaveBeenCalled();
    },
  );
  it('labels general engine advice separately and sends no listing facts to that model call', async () => {
    complete.mockResolvedValue({
      choices: [
        {
          finish_reason: 'stop',
          message: { content: 'Inspect oil and coolant systems; maintenance varies.' },
        },
      ],
    });
    const answer = await new VehicleAi(env).ask(
      { serviceHistory: 'FULL', description: 'secret listing facts' },
      'S58',
      'What commonly goes wrong with this engine?',
    );
    expect(answer).toContain('General automotive knowledge — not findings about this car');
    expect(JSON.stringify(complete.mock.calls)).not.toContain('secret listing facts');
  });
  it('discards fabricated fact IDs instead of rendering model-written vehicle claims', async () => {
    complete.mockResolvedValue({
      choices: [
        {
          message: {
            content: JSON.stringify({
              factIds: ['invented full history', 'equipment', '__proto__'],
            }),
          },
        },
      ],
    });
    expect(
      await new VehicleAi(env).select({ equipment: 'Recorded equipment: None recorded.' }),
    ).toBe('Recorded equipment: None recorded.');
  });
  it('hashes description/equipment/history changes but excludes price-only edits', async () => {
    const row = {
      title: 'Car',
      description: 'Original',
      pricePence: 100,
      status: 'LIVE',
      vehicle: {
        id: 'v',
        mileageMiles: 10000,
        derivative: null,
        equipment: [],
        modifications: [],
        motHistory: [],
      },
    };
    find.mockImplementation(async () => row);
    const original = await listingFacts('l');
    row.pricePence = 200;
    expect((await listingFacts('l')).inputHash).toBe(original.inputHash);
    row.description = 'Edited description';
    expect((await listingFacts('l')).inputHash).not.toBe(original.inputHash);
  });
  it('fails explicitly when production AI credentials are absent', async () => {
    await expect(
      new VehicleAi({ ...env, APP_ENV: 'production', OPENAI_API_KEY: '' }).select({ a: 'Fact' }),
    ).rejects.toThrow('not configured');
  });
});
