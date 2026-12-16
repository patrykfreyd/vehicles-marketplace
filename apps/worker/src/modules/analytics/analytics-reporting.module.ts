import { BullModule, InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Module, type OnModuleInit } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { ANALYTICS_DAY_MS, analyticsUtcDay, db } from '@vehicles-marketplace/db';
import { aggregateAnalyticsDay } from './aggregate-analytics-day';

const QUEUE = 'analytics-reporting';

@Processor(QUEUE)
export class AnalyticsReportingProcessor extends WorkerHost implements OnModuleInit {
  constructor(@InjectQueue(QUEUE) private readonly queue: Queue) {
    super();
  }

  async onModuleInit() {
    await this.queue.upsertJobScheduler(
      QUEUE,
      { pattern: '15 1 * * *', tz: 'UTC' },
      {
        name: 'aggregate-daily',
        data: {},
        opts: {
          attempts: 5,
          backoff: { type: 'exponential', delay: 30_000 },
          removeOnComplete: 10,
          removeOnFail: 20,
        },
      },
    );
  }

  async process(job: Job) {
    const scheduledAt = job.opts.prevMillis ?? job.timestamp;
    const end = analyticsUtcDay(new Date(scheduledAt));
    await aggregateAnalyticsDay(db, new Date(end.getTime() - ANALYTICS_DAY_MS));
  }
}

@Module({
  imports: [BullModule.registerQueue({ name: QUEUE })],
  providers: [AnalyticsReportingProcessor],
})
export class AnalyticsReportingModule {}
