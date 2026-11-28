import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { ADVERT_DRAFT_QUEUE, AdvertDraftProcessor } from './advert-drafts.processor';

@Module({
  imports: [BullModule.registerQueue({ name: ADVERT_DRAFT_QUEUE })],
  providers: [AdvertDraftProcessor],
})
export class AdvertDraftModule {}
