import { Module } from '@nestjs/common';
import { AiSearchModule } from '../ai-search/ai-search.module';
import { PricingModule } from '../pricing/pricing.module';
import { CompareController } from './compare.controller';
import { CompareService } from './compare.service';

@Module({
  imports: [AiSearchModule, PricingModule],
  controllers: [CompareController],
  providers: [CompareService],
})
export class CompareModule {}
