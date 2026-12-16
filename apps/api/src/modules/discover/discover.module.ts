import { Module } from '@nestjs/common';
import { SearchModule } from '../search/search.module';
import { PricingModule } from '../pricing/pricing.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { DiscoverController } from './discover.controller';
import { DiscoverService } from './discover.service';
import { PersonalizationService } from './personalization.service';

@Module({
  imports: [SearchModule, PricingModule, NotificationsModule],
  controllers: [DiscoverController],
  providers: [DiscoverService, PersonalizationService],
})
export class DiscoverModule {}
