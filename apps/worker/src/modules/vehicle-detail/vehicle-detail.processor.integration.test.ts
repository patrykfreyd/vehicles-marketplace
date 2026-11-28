import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { Queue, QueueEvents, Worker } from 'bullmq';
import { randomUUID } from 'node:crypto';
import { db } from '@vehicles-marketplace/db';
import { loadEnv, redisConnectionOptions, type Env } from '@vehicles-marketplace/config';
import { VehicleDetailProcessor } from './vehicle-detail.processor';

describe.skipIf(process.env.WORKER_TEST_HAS_REAL_INFRA !== 'true')(
  'Detail jobs with real BullMQ and Postgres',
  () => {
    const id = 'test-worker-detail15';
    const name = `detail-test-${randomUUID()}`;
    let queue: Queue;
    let events: QueueEvents;
    let worker: Worker;
    beforeAll(async () => {
      const env = loadEnv({
        ...process.env,
        OPENAI_API_KEY: '',
        DVSA_API_KEY: '',
        APP_ENV: 'test',
      });
      const connection = redisConnectionOptions(env.REDIS_URL);
      queue = new Queue(name, { connection });
      events = new QueueEvents(name, { connection });
      await events.waitUntilReady();
      const processor = new VehicleDetailProcessor(new ConfigService<Env, true>(env), queue);
      worker = new Worker(name, (job) => processor.process(job), { connection, concurrency: 1 });
      await worker.waitUntilReady();
      await db.user.create({ data: { id, email: `${id}@example.com` } });
      await db.vehicle.create({
        data: {
          id,
          ownerId: id,
          registration: 'AB12CDE',
          mileageMiles: 32000,
          serviceHistoryType: 'PARTIAL',
        },
      });
      await db.listing.create({
        data: {
          id,
          sellerId: id,
          vehicleId: id,
          status: 'LIVE',
          pricePence: 1000000,
          description: 'Original description',
        },
      });
    }, 20000);
    afterAll(async () => {
      await worker.close();
      await events.close();
      await queue.obliterate({ force: true });
      await queue.close();
      await db.listing.delete({ where: { id } });
      await db.vehicle.delete({ where: { id } });
      await db.user.delete({ where: { id } });
    });
    it('persists a grounded summary once, regenerates for description edits, and caches fixture MOT mileage', async () => {
      const first = await queue.add('refresh', { listingId: id });
      await first.waitUntilFinished(events, 15000);
      const initial = await db.listingAiSummary.findUniqueOrThrow({ where: { listingId: id } });
      expect(initial.summary).toContain('PARTIAL');
      await db.listing.update({ where: { id }, data: { pricePence: 900000 } });
      // Drain the separately queued MOT job before comparing the next summary hash.
      const mot = await queue.add('mot', { listingId: id });
      await mot.waitUntilFinished(events, 15000);
      const afterMot = await queue.add('refresh', { listingId: id });
      await afterMot.waitUntilFinished(events, 15000);
      const current = await db.listingAiSummary.findUniqueOrThrow({ where: { listingId: id } });
      await db.listing.update({ where: { id }, data: { pricePence: 800000 } });
      const price = await queue.add('refresh', { listingId: id });
      await price.waitUntilFinished(events, 15000);
      expect(
        (await db.listingAiSummary.findUniqueOrThrow({ where: { listingId: id } })).generatedAt,
      ).toEqual(current.generatedAt);
      await db.listing.update({ where: { id }, data: { description: 'Updated description' } });
      const edit = await queue.add('refresh', { listingId: id });
      await edit.waitUntilFinished(events, 15000);
      const updated = await db.listingAiSummary.findUniqueOrThrow({ where: { listingId: id } });
      expect(updated.inputHash).not.toBe(current.inputHash);
      expect(updated.summary).toContain('Updated description');
      expect(await db.vehicleMotHistory.findMany({ where: { vehicleId: id } })).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ odometerValue: 24000, odometerUnit: 'MI', result: 'PASS' }),
          expect.objectContaining({ odometerValue: 31000, result: 'FAIL' }),
        ]),
      );
      expect((await db.vehicle.findUniqueOrThrow({ where: { id } })).motFetchedAt).not.toBeNull();
    }, 30000);
  },
);
