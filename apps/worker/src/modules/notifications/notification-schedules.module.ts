import { BullModule, InjectQueue } from '@nestjs/bullmq';
import { Injectable, Module, type OnModuleInit } from '@nestjs/common';
import { NOTIFICATIONS_QUEUE } from '@vehicles-marketplace/config';
import type { Queue } from 'bullmq';

@Injectable()
class NotificationSchedules implements OnModuleInit {
  constructor(@InjectQueue(NOTIFICATIONS_QUEUE) private readonly queue: Queue) {}

  async onModuleInit() {
    await Promise.all([
      this.queue.upsertJobScheduler(
        'notification-delivery',
        { every: 5_000 },
        {
          name: 'deliver',
          opts: { removeOnComplete: true, removeOnFail: 20 },
        },
      ),
      this.queue.upsertJobScheduler(
        'saved-search-matches',
        { every: 3 * 60 * 60_000 },
        {
          name: 'saved-searches',
          opts: {
            attempts: 3,
            backoff: { type: 'exponential', delay: 30_000 },
            removeOnComplete: true,
            removeOnFail: 20,
          },
        },
      ),
    ]);
  }
}

@Module({
  imports: [BullModule.registerQueue({ name: NOTIFICATIONS_QUEUE })],
  providers: [NotificationSchedules],
  exports: [BullModule],
})
export class NotificationSchedulesModule {}
