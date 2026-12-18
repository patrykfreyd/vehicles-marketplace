import { Processor, WorkerHost, InjectQueue } from '@nestjs/bullmq';
import { ConfigService } from '@nestjs/config';
import type { OnModuleInit } from '@nestjs/common';
import { Job, Queue } from 'bullmq';
import { randomUUID } from 'node:crypto';
import { db } from '@vehicles-marketplace/db';
import type { Env } from '@vehicles-marketplace/config';
import {
  DETAIL_QUEUE,
  createDvsaClient,
  hasConsistentMileage,
  listingFacts,
  VehicleAi,
  type DvsaMotClient,
} from '@vehicles-marketplace/vehicle-intelligence';

@Processor(DETAIL_QUEUE, { concurrency: 1 })
export class VehicleDetailProcessor extends WorkerHost implements OnModuleInit {
  private readonly ai: VehicleAi;
  private readonly mot: DvsaMotClient;
  constructor(
    config: ConfigService<Env, true>,
    @InjectQueue(DETAIL_QUEUE) private readonly queue: Queue,
  ) {
    super();
    this.ai = new VehicleAi({
      APP_ENV: config.get('APP_ENV', { infer: true }),
      OPENAI_API_KEY: config.get('OPENAI_API_KEY', { infer: true }),
      OPENAI_DETAIL_MODEL: config.get('OPENAI_DETAIL_MODEL', { infer: true }),
    });
    this.mot = createDvsaClient({
      APP_ENV: config.get('APP_ENV', { infer: true }),
      DVSA_API_KEY: config.get('DVSA_API_KEY', { infer: true }),
      DVSA_CLIENT_ID: config.get('DVSA_CLIENT_ID', { infer: true }),
      DVSA_CLIENT_SECRET: config.get('DVSA_CLIENT_SECRET', { infer: true }),
      DVSA_TOKEN_URL: config.get('DVSA_TOKEN_URL', { infer: true }),
      DVSA_SCOPE: config.get('DVSA_SCOPE', { infer: true }),
      DVSA_API_BASE_URL: config.get('DVSA_API_BASE_URL', { infer: true }),
    });
  }
  async onModuleInit() {
    // Reconciliation recovers enqueue failures and detects catalogue/media equipment changes.
    await this.queue.upsertJobScheduler(
      'detail-reconcile',
      { every: 15 * 60_000 },
      { name: 'reconcile', data: {}, opts: { removeOnComplete: 10, removeOnFail: 20 } },
    );
  }
  async process(job: Job<{ listingId?: string }>) {
    if (job.name === 'reconcile') {
      let cursor: string | undefined;
      for (;;) {
        const rows = await db.listing.findMany({
          where: { status: { in: ['LIVE', 'RESERVED'] } },
          select: { id: true },
          orderBy: { id: 'asc' },
          take: 100,
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
        });
        for (const row of rows)
          await this.queue.add(
            'refresh',
            { listingId: row.id },
            {
              removeOnComplete: 100,
              removeOnFail: 100,
              attempts: 3,
              backoff: { type: 'exponential', delay: 5000 },
            },
          );
        if (rows.length < 100) break;
        cursor = rows[rows.length - 1]!.id;
      }
      return;
    }
    const listingId = job.data.listingId;
    if (!listingId) throw new Error('Missing listing ID');
    const listing = await db.listing.findUnique({
      where: { id: listingId },
      include: { vehicle: true },
    });
    if (!listing || !['LIVE', 'RESERVED'].includes(listing.status)) return;
    if (job.name === 'mot') {
      if (
        listing.vehicle.motFetchedAt &&
        Date.now() - listing.vehicle.motFetchedAt.getTime() < 24 * 3600_000
      )
        return;
      const tests = await this.mot.lookup(listing.vehicle.registration);
      await db.$transaction(async (tx) => {
        const [vehicle] = await tx.$queryRaw<
          { registration: string; mileageMiles: number; motFetchedAt: Date | null }[]
        >`
          SELECT registration, mileage_miles AS "mileageMiles", mot_fetched_at AS "motFetchedAt"
          FROM vehicles WHERE id = ${listing.vehicleId}
          FOR UPDATE
        `;
        if (
          !vehicle ||
          vehicle.registration !== listing.vehicle.registration ||
          (vehicle.motFetchedAt &&
            vehicle.motFetchedAt > (listing.vehicle.motFetchedAt ?? new Date(0)))
        )
          return;
        await tx.vehicleMotHistory.deleteMany({ where: { vehicleId: listing.vehicleId } });
        if (tests.length)
          await tx.vehicleMotHistory.createMany({
            data: tests.map((t) => ({
              ...t,
              id: randomUUID(),
              vehicleId: listing.vehicleId,
              testDate: new Date(t.testDate),
              fetchedAt: new Date(t.fetchedAt),
            })),
          });
        await tx.vehicle.update({
          where: { id: listing.vehicleId },
          data: {
            motFetchedAt: new Date(),
            mileageConsistencyFlag: hasConsistentMileage(tests, vehicle.mileageMiles),
          },
        });
      });
      return;
    }
    // MOT outages cannot prevent summary generation, and vice versa.
    await this.queue.add(
      'mot',
      { listingId },
      {
        attempts: 3,
        backoff: { type: 'exponential', delay: 10000 },
        removeOnComplete: 100,
        removeOnFail: 100,
      },
    );
    const context = await listingFacts(listingId);
    const existing = await db.listingAiSummary.findUnique({ where: { listingId } });
    if (existing?.inputHash === context.inputHash) return;
    const summary = await this.ai.select(context.facts);
    const latest = await listingFacts(listingId);
    if (latest.inputHash !== context.inputHash || !['LIVE', 'RESERVED'].includes(latest.status))
      return;
    await db.listingAiSummary.upsert({
      where: { listingId },
      create: { id: randomUUID(), listingId, summary, inputHash: context.inputHash },
      update: { summary, inputHash: context.inputHash, generatedAt: new Date() },
    });
  }
}
