import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import type { Job, Queue } from 'bullmq';
import { loadEnv, type Env } from '@vehicles-marketplace/config';
import { VehicleDetailProcessor } from './vehicle-detail.processor';

const { listing, summary, facts, select, lookup, tx } = vi.hoisted(() => ({
  listing: vi.fn(),
  summary: { findUnique: vi.fn(), upsert: vi.fn() },
  facts: vi.fn(),
  select: vi.fn(),
  lookup: vi.fn(),
  tx: {
    $queryRaw: vi.fn(),
    vehicleMotHistory: { deleteMany: vi.fn(), createMany: vi.fn() },
    vehicle: { update: vi.fn() },
  },
}));
vi.mock('@vehicles-marketplace/db', () => ({
  db: {
    listing: { findUnique: listing },
    listingAiSummary: summary,
    $transaction: (fn: (transaction: typeof tx) => unknown) => fn(tx),
  },
}));
vi.mock('@vehicles-marketplace/vehicle-intelligence', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@vehicles-marketplace/vehicle-intelligence')>()),
  DETAIL_QUEUE: 'vehicle-detail',
  listingFacts: facts,
  createDvsaClient: () => ({ lookup }),
  VehicleAi: class {
    select = select;
  },
}));
const config = new ConfigService<Env, true>(
  loadEnv({
    DATABASE_URL: 'postgresql://local/test',
    REDIS_URL: 'redis://localhost',
    AUTH_SECRET: 'test',
  }),
);
const queue = { add: vi.fn().mockResolvedValue({}), upsertJobScheduler: vi.fn() };
const process = (name = 'refresh') =>
  new VehicleDetailProcessor(config, queue as unknown as Queue).process({
    name,
    data: { listingId: 'l' },
  } as Job<{ listingId?: string }>);
beforeEach(() => {
  vi.clearAllMocks();
  tx.$queryRaw.mockResolvedValue([
    { registration: 'AB12CDE', mileageMiles: 16000, motFetchedAt: null },
  ]);
  listing.mockResolvedValue({
    id: 'l',
    status: 'LIVE',
    vehicleId: 'v',
    vehicle: { registration: 'AB12CDE', motFetchedAt: null },
  });
  facts.mockResolvedValue({
    facts: { serviceHistory: 'PARTIAL' },
    inputHash: 'hash1',
    status: 'LIVE',
  });
  summary.findUnique.mockResolvedValue(null);
  select.mockResolvedValue('Seller-declared service history: PARTIAL.');
});
describe('Vehicle detail worker', () => {
  it('generates once on publish, skips duplicate/price-only jobs, and regenerates meaningful edits', async () => {
    await process();
    expect(select).toHaveBeenCalledTimes(1);
    expect(summary.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ listingId: 'l', inputHash: 'hash1' }),
      }),
    );
    summary.findUnique.mockResolvedValue({ inputHash: 'hash1' });
    await process();
    expect(select).toHaveBeenCalledTimes(1);
    facts.mockResolvedValue({
      facts: { description: 'Edited' },
      inputHash: 'hash2',
      status: 'LIVE',
    });
    await process();
    expect(select).toHaveBeenCalledTimes(2);
  });
  it('does not save an answer when inputs change during generation', async () => {
    facts
      .mockResolvedValueOnce({ facts: {}, inputHash: 'old', status: 'LIVE' })
      .mockResolvedValueOnce({ facts: {}, inputHash: 'new', status: 'LIVE' });
    await process();
    expect(summary.upsert).not.toHaveBeenCalled();
  });
  it('ignores non-public listings', async () => {
    listing.mockResolvedValue({ status: 'PAUSED' });
    await process();
    expect(select).not.toHaveBeenCalled();
  });
  it('queues MOT independently even when AI fails', async () => {
    select.mockRejectedValueOnce(new Error('AI unavailable'));
    await expect(process()).rejects.toThrow('AI unavailable');
    expect(queue.add).toHaveBeenCalledWith('mot', { listingId: 'l' }, expect.any(Object));
  });
  it('replaces cached MOT records atomically only after a successful provider response', async () => {
    lookup.mockRejectedValueOnce(new Error('DVSA unavailable'));
    await expect(process('mot')).rejects.toThrow('DVSA unavailable');
    expect(tx.vehicleMotHistory.deleteMany).not.toHaveBeenCalled();
    lookup.mockResolvedValueOnce([
      {
        testId: 'test1',
        testDate: '2025-01-01T00:00:00.000Z',
        result: 'PASS',
        odometerValue: 12000,
        odometerUnit: 'MI',
        advisories: [],
        defects: [],
        fetchedAt: '2026-01-01T00:00:00.000Z',
      },
    ]);
    await process('mot');
    expect(tx.vehicleMotHistory.createMany).toHaveBeenCalledWith({
      data: [expect.objectContaining({ testId: 'test1', vehicleId: 'v', odometerValue: 12000 })],
    });
    expect(tx.vehicle.update).toHaveBeenCalledWith({
      where: { id: 'v' },
      data: { motFetchedAt: expect.any(Date), mileageConsistencyFlag: true },
    });
  });
  it('stores a failed check when readings decrease between successive MOT tests', async () => {
    lookup.mockResolvedValueOnce([
      {
        testId: 'new',
        testDate: '2025-02-01',
        odometerValue: 12000,
        odometerUnit: 'MI',
        fetchedAt: '2026-01-01',
      },
      {
        testId: 'old',
        testDate: '2025-01-01',
        odometerValue: 13000,
        odometerUnit: 'MI',
        fetchedAt: '2026-01-01',
      },
    ]);
    await process('mot');
    expect(tx.vehicle.update).toHaveBeenCalledWith({
      where: { id: 'v' },
      data: { motFetchedAt: expect.any(Date), mileageConsistencyFlag: false },
    });
  });
  it('does not refetch MOT before the 24-hour refresh deadline, including empty histories', async () => {
    listing.mockResolvedValue({ status: 'LIVE', vehicle: { motFetchedAt: new Date() } });
    await process('mot');
    expect(lookup).not.toHaveBeenCalled();
  });
});
