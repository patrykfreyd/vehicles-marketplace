import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { createZodDto } from 'nestjs-zod';
import { AnalyticsBatchSchema } from '@vehicles-marketplace/analytics-types';
import type { CurrentUser } from '@vehicles-marketplace/validation';
import { OptionalAuth } from '../auth/optional-auth.decorator';
import { OptionalCurrentUser } from '../auth/current-user.decorator';
import { AnalyticsService } from './analytics.service';

class AnalyticsBatchDto extends createZodDto(AnalyticsBatchSchema) {}

@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Post('events')
  @OptionalAuth()
  @HttpCode(204)
  async ingest(
    @OptionalCurrentUser() user: CurrentUser | undefined,
    @Body() body: AnalyticsBatchDto,
  ) {
    await this.analytics.ingest(body.events, user?.id);
  }
}
