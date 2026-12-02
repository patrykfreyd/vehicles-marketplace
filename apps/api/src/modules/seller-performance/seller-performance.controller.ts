import { Body, Controller, Get, Header, HttpCode, Param, Post, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { createZodDto, ZodResponse } from 'nestjs-zod';
import {
  AdvertScoreSchema,
  CompetitorIntelligenceSchema,
  FunnelQuerySchema,
  ListingFunnelSchema,
  ListingImpressionBatchSchema,
  SellerCoachSchema,
  type CurrentUser as User,
} from '@vehicles-marketplace/validation';
import { CurrentUser, OptionalCurrentUser } from '../auth/current-user.decorator';
import { OptionalAuth } from '../auth/optional-auth.decorator';
import { ImpressionsService } from './impressions.service';
import { SellerCoachService } from './seller-coach.service';
import { SellerPerformanceService } from './seller-performance.service';

class ImpressionBatchDto extends createZodDto(ListingImpressionBatchSchema) {}
class FunnelQueryDto extends createZodDto(FunnelQuerySchema) {}
class FunnelDto extends createZodDto(ListingFunnelSchema) {}
class AdvertScoreDto extends createZodDto(AdvertScoreSchema) {}
class CompetitorIntelligenceDto extends createZodDto(CompetitorIntelligenceSchema) {}
class SellerCoachDto extends createZodDto(SellerCoachSchema) {}

@Controller('listings')
export class SellerPerformanceController {
  constructor(
    private readonly impressions: ImpressionsService,
    private readonly performance: SellerPerformanceService,
    private readonly sellerCoach: SellerCoachService,
  ) {}

  @Post('impressions')
  @OptionalAuth()
  @HttpCode(204)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  async recordImpressions(
    @OptionalCurrentUser() user: User | undefined,
    @Body() body: ImpressionBatchDto,
  ) {
    await this.impressions.record(body.listingIds, body.surface, user?.id);
  }

  @Get(':id/funnel')
  @Header('Cache-Control', 'private, no-store')
  @ZodResponse({ status: 200, type: FunnelDto })
  funnel(@CurrentUser() user: User, @Param('id') id: string, @Query() query: FunnelQueryDto) {
    return this.performance.funnel(user.id, id, query.range);
  }

  @Get(':id/advert-score')
  @Header('Cache-Control', 'private, no-store')
  @ZodResponse({ status: 200, type: AdvertScoreDto })
  async score(@CurrentUser() user: User, @Param('id') id: string) {
    return (await this.performance.score(user.id, id)).score;
  }

  @Get(':id/competitor-intelligence')
  @Header('Cache-Control', 'private, no-store')
  @ZodResponse({ status: 200, type: CompetitorIntelligenceDto })
  competitorIntelligence(@CurrentUser() user: User, @Param('id') id: string) {
    return this.performance.competitorIntelligence(user.id, id);
  }

  @Get(':id/coach')
  @Header('Cache-Control', 'private, no-store')
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  @ZodResponse({ status: 200, type: SellerCoachDto })
  coach(@CurrentUser() user: User, @Param('id') id: string) {
    return this.sellerCoach.coach(user.id, id);
  }
}
