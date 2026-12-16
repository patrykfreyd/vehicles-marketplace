import { BullModule, InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Module, type OnModuleInit } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { db } from '@vehicles-marketplace/db';
import { computeProfiles } from './compute-profiles';

const QUEUE = 'personalization';

@Processor(QUEUE)
export class PersonalizationProcessor extends WorkerHost implements OnModuleInit {
  constructor(@InjectQueue(QUEUE) private readonly queue: Queue) {
    super();
  }

  async onModuleInit() {
    await this.queue.upsertJobScheduler(
      QUEUE,
      { pattern: '30 2 * * *', tz: 'UTC' },
      {
        name: 'compute-profiles',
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
    await computeProfiles(db, new Date(job.opts.prevMillis ?? job.timestamp));
  }
}

@Module({
  imports: [BullModule.registerQueue({ name: QUEUE })],
  providers: [PersonalizationProcessor],
})
export class PersonalizationModule {}
