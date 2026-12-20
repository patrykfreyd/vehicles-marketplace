import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { DEALER_BULK_QUEUE } from '@vehicles-marketplace/validation';
import { DealerBulkProcessor } from './dealer-bulk.processor';

@Module({
  imports: [BullModule.registerQueue({ name: DEALER_BULK_QUEUE })],
  providers: [DealerBulkProcessor],
})
export class DealerBulkModule {}
