import { Module } from '@nestjs/common';
import { SearchModule } from '../search/search.module';
import { PricingService } from './pricing.service';

@Module({
  imports: [SearchModule],
  providers: [PricingService],
  exports: [PricingService],
})
export class PricingModule {}
