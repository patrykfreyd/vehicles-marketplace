import { Module } from '@nestjs/common';
import { DetailJobsModule } from '../listings/detail-jobs.module';
import { PricingModule } from '../pricing/pricing.module';
import { VehiclesController } from './vehicles.controller';
import { VehiclesService } from './vehicles.service';

@Module({
  imports: [DetailJobsModule, PricingModule],
  controllers: [VehiclesController],
  providers: [VehiclesService],
  exports: [VehiclesService],
})
export class VehiclesModule {}
