import { Module, type OnModuleInit } from '@nestjs/common';
import { BullModule, InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { db } from '@vehicles-marketplace/db';

const QUEUE = 'analytics-retention';
const RAW_RETENTION_MONTHS = 24;

export function analyticsRetentionCutoff(now: Date) {
  const cutoff = new Date(now);
  const day = cutoff.getUTCDate();
  cutoff.setUTCDate(1);
  cutoff.setUTCMonth(cutoff.getUTCMonth() - RAW_RETENTION_MONTHS + 1, 0);
  cutoff.setUTCDate(Math.min(day, cutoff.getUTCDate()));
  return cutoff;
}

@Processor(QUEUE)
class AnalyticsRetentionProcessor extends WorkerHost implements OnModuleInit {
  constructor(@InjectQueue(QUEUE) private readonly queue: Queue) {
    super();
  }

  async onModuleInit() {
    await this.queue.upsertJobScheduler(
      QUEUE,
      { pattern: '0 3 * * *', tz: 'UTC' },
      { name: 'prune-raw-events', data: {}, opts: { removeOnComplete: 10, removeOnFail: 20 } },
    );
  }

  async process() {
    await db.analyticsEvent.deleteMany({
      where: { occurredAt: { lt: analyticsRetentionCutoff(new Date()) } },
    });
  }
}

@Module({
  imports: [BullModule.registerQueue({ name: QUEUE })],
  providers: [AnalyticsRetentionProcessor],
})
export class AnalyticsRetentionModule {}
