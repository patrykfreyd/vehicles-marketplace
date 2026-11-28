import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { DETAIL_QUEUE } from '@vehicles-marketplace/vehicle-intelligence';
import { VehicleDetailProcessor } from './vehicle-detail.processor';
@Module({
  imports: [BullModule.registerQueue({ name: DETAIL_QUEUE })],
  providers: [VehicleDetailProcessor],
})
export class VehicleDetailModule {}
