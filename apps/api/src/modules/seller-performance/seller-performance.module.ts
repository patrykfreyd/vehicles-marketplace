import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module';
import { PricingModule } from '../pricing/pricing.module';
import { ImpressionsService } from './impressions.service';
import { SellerCoachService } from './seller-coach.service';
import { SellerMetricsService } from './seller-metrics.service';
import { SellerPerformanceController } from './seller-performance.controller';
import { SellerPerformanceService } from './seller-performance.service';

@Module({
  imports: [MediaModule, PricingModule],
  controllers: [SellerPerformanceController],
  providers: [
    ImpressionsService,
    SellerMetricsService,
    SellerPerformanceService,
    SellerCoachService,
  ],
  exports: [SellerCoachService, SellerPerformanceService, SellerMetricsService],
})
export class SellerPerformanceModule {}
