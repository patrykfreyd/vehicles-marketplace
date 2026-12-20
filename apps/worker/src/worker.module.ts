/**
 * The queue-consuming process's module graph (§6): shares
 * `packages/config`'s env validation with `apps/api`, but imports only
 * modules that register BullMQ processors — never a controller-only
 * module. `DiagnosticsModule` is this plan's own throwaway proof that the
 * pipeline works end-to-end (§9); every real queue (image processing,
 * notifications, ...) is registered by its owning plan the same way.
 */
import { DealerBulkModule } from './modules/dealers/dealer-bulk.module';
import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { loadEnv, redisConnectionOptions, type Env } from '@vehicles-marketplace/config';
import { DbModule } from './common/db/db.module';
import { StorageModule } from './common/storage/storage.module';
import { DiagnosticsModule } from './modules/diagnostics/diagnostics.module';
import { ImageProcessingModule } from './modules/image-processing/image-processing.module';
import { VehicleDetailModule } from './modules/vehicle-detail/vehicle-detail.module';
import { AdvertDraftModule } from './modules/advert-drafts/advert-drafts.module';
import { ListingMetricsModule } from './modules/listing-metrics/listing-metrics.module';
import { AnalyticsRetentionModule } from './modules/analytics/analytics-retention.module';
import { AnalyticsReportingModule } from './modules/analytics/analytics-reporting.module';
import { PersonalizationModule } from './modules/personalization/personalization.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: loadEnv }),
    DbModule,
    StorageModule,
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        // BullMQ owns and closes these connections on application shutdown.
        connection: redisConnectionOptions(config.get('REDIS_URL', { infer: true })),
      }),
    }),
    DiagnosticsModule,
    ImageProcessingModule,
    VehicleDetailModule,
    AdvertDraftModule,
    ListingMetricsModule,
    AnalyticsRetentionModule,
    AnalyticsReportingModule,
    PersonalizationModule,
    DealerBulkModule,
  ],
})
export class WorkerModule {}
