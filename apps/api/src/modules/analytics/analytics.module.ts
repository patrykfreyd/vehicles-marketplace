import { Module } from '@nestjs/common';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';
import { AnalyticsAdminController } from './analytics-admin.controller';
import { AnalyticsDailyService } from './analytics-daily.service';
import { AnalyticsReportsService } from './analytics-reports.service';
import { SearchModule } from '../search/search.module';

@Module({
  imports: [SearchModule],
  controllers: [AnalyticsController, AnalyticsAdminController],
  providers: [AnalyticsService, AnalyticsDailyService, AnalyticsReportsService],
})
export class AnalyticsModule {}
