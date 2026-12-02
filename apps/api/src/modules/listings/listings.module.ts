import { Module } from '@nestjs/common';
import { SearchModule } from '../search/search.module';
import { PricingModule } from '../pricing/pricing.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { DetailJobsModule } from './detail-jobs.module';
import { VehicleDetailService } from './vehicle-detail.service';
import { VehicleDetailController } from './vehicle-detail.controller';
import { VehicleAiThrottleGuard } from './vehicle-ai-throttle.guard';
import { ConfigService } from '@nestjs/config';
import type { Env } from '@vehicles-marketplace/config';
import { VehiclesModule } from '../vehicles/vehicles.module';
import { HttpPostcodeGeocoder } from './geocoding/postcode-geocoder.http';
import { POSTCODE_GEOCODER } from './geocoding/postcode-geocoder.tokens';
import { ListingsController } from './listings.controller';
import { ListingsService } from './listings.service';
import { AdvertDraftsController } from './advert-drafts.controller';
import { AdvertDraftsService } from './advert-drafts.service';

@Module({
  imports: [VehiclesModule, SearchModule, DetailJobsModule, PricingModule, NotificationsModule],
  controllers: [ListingsController, VehicleDetailController, AdvertDraftsController],
  providers: [
    ListingsService,
    AdvertDraftsService,
    VehicleDetailService,
    VehicleAiThrottleGuard,
    // postcodes.io needs no API key (plans/13-search-filtering.md §3/§10.1)
    // — unlike `DVLA_CLIENT`, there's no fake-vs-real selection to make
    // here; every environment wires the real HTTP client. Tests that need
    // a deterministic result construct `ListingsService` directly with a
    // `FakePostcodeGeocoder` instead (same pattern as `VehicleLookupService`
    // tests do for `DvlaClient`).
    {
      provide: POSTCODE_GEOCODER,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        new HttpPostcodeGeocoder({
          baseUrl: config.get('POSTCODES_IO_BASE_URL', { infer: true }),
        }),
    },
  ],
  exports: [ListingsService],
})
export class ListingsModule {}
