import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { LISTING_METRICS_QUEUE, ListingMetricsProcessor } from './listing-metrics.processor';
import { NotificationSchedulesModule } from '../notifications/notification-schedules.module';

@Module({
  imports: [BullModule.registerQueue({ name: LISTING_METRICS_QUEUE }), NotificationSchedulesModule],
  providers: [ListingMetricsProcessor],
})
export class ListingMetricsModule {}
