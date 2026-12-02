import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { LISTING_METRICS_QUEUE, ListingMetricsProcessor } from './listing-metrics.processor';

@Module({
  imports: [BullModule.registerQueue({ name: LISTING_METRICS_QUEUE })],
  providers: [ListingMetricsProcessor],
})
export class ListingMetricsModule {}
