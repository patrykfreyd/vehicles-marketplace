import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { NOTIFICATIONS_QUEUE } from '@vehicles-marketplace/config';
import type { Job } from 'bullmq';
import { PricingModule } from '../pricing/pricing.module';
import { SearchModule } from '../search/search.module';
import { SellerPerformanceModule } from '../seller-performance/seller-performance.module';
import { NotificationAlertsService } from './notification-alerts.service';
import { NotificationDeliveryService } from './notification-delivery.service';
import { NotificationsModule } from './notifications.module';
import { NotificationsService } from './notifications.service';
import {
  VIEWING_NOTIFICATION_JOB,
  ViewingNotifications,
  ViewingNotificationsModule,
  type ViewingNotificationJob,
} from './viewing-notifications';

// The worker schedules these jobs. The API consumes them so search, the
// seller coach and SMTP use their existing providers.
@Processor(NOTIFICATIONS_QUEUE, { concurrency: 4 })
export class NotificationProcessor extends WorkerHost {
  constructor(
    private readonly notifications: NotificationsService,
    private readonly alerts: NotificationAlertsService,
    private readonly delivery: NotificationDeliveryService,
    private readonly viewings: ViewingNotifications,
  ) {
    super();
  }

  async process(job: Job<{ day?: string }>) {
    switch (job.name) {
      case 'deliver':
        await this.viewings.schedulePending();
        await this.notifications.flushDigests();
        return this.delivery.dispatch();
      case 'saved-searches':
        return this.alerts.savedSearchMatches();
      case 'nightly-alerts':
        if (!job.data.day) throw new Error('Nightly alerts need an aggregation date');
        return this.alerts.nightly(new Date(job.data.day));
      case VIEWING_NOTIFICATION_JOB:
        return this.viewings.deliver(job.data as ViewingNotificationJob);
      default:
        throw new Error(`Unknown notification job ${job.name}`);
    }
  }
}

@Module({
  imports: [
    ViewingNotificationsModule,
    NotificationsModule,
    SearchModule,
    PricingModule,
    SellerPerformanceModule,
  ],
  providers: [NotificationProcessor, NotificationAlertsService, NotificationDeliveryService],
})
export class NotificationJobsModule {}
