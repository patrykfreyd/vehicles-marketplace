import { Module } from '@nestjs/common';
import { AiSearchModule } from '../ai-search/ai-search.module';
import { CompareController } from './compare.controller';
import { CompareService } from './compare.service';

@Module({
  imports: [AiSearchModule],
  controllers: [CompareController],
  providers: [CompareService],
})
export class CompareModule {}
