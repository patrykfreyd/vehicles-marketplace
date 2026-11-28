import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { DETAIL_QUEUE } from '@vehicles-marketplace/vehicle-intelligence';
import { DetailJobsService } from './detail-jobs.service';
@Module({
  imports: [BullModule.registerQueue({ name: DETAIL_QUEUE })],
  providers: [DetailJobsService],
  exports: [DetailJobsService],
})
export class DetailJobsModule {}
