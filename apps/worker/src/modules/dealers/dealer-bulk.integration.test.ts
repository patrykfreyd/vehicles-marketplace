import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import type { Job } from 'bullmq';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db } from '@vehicles-marketplace/db';
import type { Env } from '@vehicles-marketplace/config';
import { DealerBulkProcessor } from './dealer-bulk.processor';

describe.skipIf(process.env.WORKER_TEST_HAS_REAL_INFRA !== 'true')('Dealer CSV import', () => {
  const id = 'dealer-import-' + randomUUID();
  const processor = new DealerBulkProcessor(
    new ConfigService<Env, true>({ DVLA_API_KEY: '', DVLA_API_BASE_URL: 'https://example.test' }),
  );
  beforeAll(async () => {
    await db.user.create({ data: { id, email: id + '@example.test' } });
    await db.dealer.create({
      data: {
        id,
        businessName: 'Fixture Motors',
        staff: { create: { id, userId: id, role: 'OWNER' } },
      },
    });
    await db.dealerBulkUpload.create({
      data: { id, dealerId: id, requestedById: id, totalRows: 4 },
    });
  });
  afterAll(async () => {
    await db.listing.deleteMany({ where: { dealerId: id } });
    await db.vehicle.deleteMany({ where: { ownerId: id } });
    await db.vehicleLookup.deleteMany({ where: { requestedByUserId: id } });
    await db.dealer.deleteMany({ where: { id } });
    await db.user.deleteMany({ where: { id } });
  });
  it('creates valid draft rows and reports exactly two invalid rows on repeated processing', async () => {
    const rows = ['YA22GZX', 'UM00TCH', 'NF00TFD', '%%%'].map((registration, index) => ({
      rowNumber: index + 2,
      fields: { registration, mileageMiles: '15000', pricePence: '1000000' },
      malformed: false,
    }));
    const job = {
      data: { uploadId: id, rows },
      attemptsMade: 0,
      opts: { attempts: 1 },
    } as unknown as Job<Parameters<DealerBulkProcessor['process']>[0]['data']>;
    await processor.process(job);
    await processor.process(job);
    const upload = await db.dealerBulkUpload.findUniqueOrThrow({
      where: { id },
      include: { rows: true },
    });
    expect(upload.status).toBe('COMPLETED');
    expect(upload.rows.filter((row) => row.errors.length)).toHaveLength(2);
    expect(upload.rows.filter((row) => row.listingId)).toHaveLength(2);
    expect(await db.listing.count({ where: { dealerId: id, status: 'DRAFT' } })).toBe(2);
  });
});
