import { Injectable } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { DETAIL_QUEUE } from '@vehicles-marketplace/vehicle-intelligence';

@Injectable()
export class DetailJobsService {
  constructor(@InjectQueue(DETAIL_QUEUE) private readonly queue: Queue) {}
  async refresh(listingId: string) {
    await this.queue.add(
      'refresh',
      { listingId },
      {
        attempts: 3,
        backoff: { type: 'exponential', delay: 5000 },
        removeOnComplete: 100,
        removeOnFail: 100,
      },
    );
  }
}
