import { Module } from '@nestjs/common';
import { ListingsModule } from '../listings/listings.module';
import { MediaModule } from '../media/media.module';
import { AdvertAssistanceController } from './advert-assistance.controller';
import { AdvertAssistanceService } from './advert-assistance.service';

@Module({
  imports: [ListingsModule, MediaModule],
  controllers: [AdvertAssistanceController],
  providers: [AdvertAssistanceService],
})
export class AdvertAssistanceModule {}
