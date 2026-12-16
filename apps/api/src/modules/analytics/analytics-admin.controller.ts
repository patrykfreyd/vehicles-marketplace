import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ZodResponse, createZodDto } from 'nestjs-zod';
import {
  AnalyticsAttributionReportSchema,
  AnalyticsDailyReportSchema,
  AnalyticsDemandReportSchema,
  AnalyticsReportQuerySchema,
} from '@vehicles-marketplace/validation';
import { AdminGuard } from '../auth/admin.guard';
import { AnalyticsDailyService } from './analytics-daily.service';
import { AnalyticsReportsService } from './analytics-reports.service';

class ReportQueryDto extends createZodDto(AnalyticsReportQuerySchema) {}
class DailyReportDto extends createZodDto(AnalyticsDailyReportSchema) {}
class DemandReportDto extends createZodDto(AnalyticsDemandReportSchema) {}
class AttributionReportDto extends createZodDto(AnalyticsAttributionReportSchema) {}

@Controller('admin/analytics')
@UseGuards(AdminGuard)
export class AnalyticsAdminController {
  constructor(
    private readonly daily: AnalyticsDailyService,
    private readonly reports: AnalyticsReportsService,
  ) {}

  @Get('daily')
  @ZodResponse({ status: 200, type: DailyReportDto })
  dailyReport(@Query() query: ReportQueryDto) {
    return this.daily.report(query);
  }

  @Get('demand-gap')
  @ZodResponse({ status: 200, type: DemandReportDto })
  demandGap(@Query() query: ReportQueryDto) {
    return this.reports.demandGap(query);
  }

  @Get('attribution')
  @ZodResponse({ status: 200, type: AttributionReportDto })
  attribution(@Query() query: ReportQueryDto) {
    return this.reports.attribution(query);
  }
}
