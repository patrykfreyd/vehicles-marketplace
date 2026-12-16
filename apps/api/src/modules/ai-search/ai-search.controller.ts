import { Body, Controller, HttpCode, Post, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { createZodDto, ZodResponse } from 'nestjs-zod';
import {
  AiMessageRequestSchema,
  AiMessageResponseSchema,
  type CurrentUser as User,
} from '@vehicles-marketplace/validation';
import { CurrentUser } from '../auth/current-user.decorator';
import { EmailVerifiedGuard } from '../auth/email-verified.guard';
import { AiSearchThrottleGuard } from './ai-search-throttle.guard';
import { AiSearchService } from './ai-search.service';
import { aiSearchUsageContext, type AiFeature } from './ai-search.provider';

export class AiMessageRequestDto extends createZodDto(AiMessageRequestSchema) {}
export class AiMessageResponseDto extends createZodDto(AiMessageResponseSchema) {}

@Controller('ai-search')
@UseGuards(EmailVerifiedGuard, AiSearchThrottleGuard)
export class AiSearchController {
  constructor(private readonly service: AiSearchService) {}

  @Post('message')
  @HttpCode(200)
  @ZodResponse({ status: 200, type: AiMessageResponseDto })
  message(
    @CurrentUser() user: User,
    @Body() body: AiMessageRequestDto,
    @Res({ passthrough: true }) response?: Response,
  ) {
    return this.run(user.id, 'AI_SEARCH', body, response);
  }

  @Post('car-finder/message')
  @HttpCode(200)
  @ZodResponse({ status: 200, type: AiMessageResponseDto })
  carFinder(
    @CurrentUser() user: User,
    @Body() body: AiMessageRequestDto,
    @Res({ passthrough: true }) response?: Response,
  ) {
    return this.run(user.id, 'AI_CAR_FINDER', body, response);
  }

  private run(userId: string, feature: AiFeature, body: AiMessageRequestDto, response?: Response) {
    if (!response) return this.service.message(userId, feature, body);
    return aiSearchUsageContext.run([], async () => {
      try {
        return await this.service.message(userId, feature, body);
      } finally {
        const calls = aiSearchUsageContext.getStore()!;
        const sum = (key: 'inputTokens' | 'outputTokens' | 'estimatedCostUsd') => {
          const known = calls.flatMap((call) => call[key] ?? []);
          return known.length ? known.reduce((total, value) => total + value, 0) : null;
        };
        if (calls.length)
          response.setHeader(
            'X-AI-Usage',
            JSON.stringify({
              model: calls[0]!.model,
              calls: calls.length,
              providerLatencyMs: calls.reduce((total, call) => total + call.latencyMs, 0),
              inputTokens: sum('inputTokens'),
              outputTokens: sum('outputTokens'),
              estimatedCostUsd: sum('estimatedCostUsd'),
            }),
          );
      }
    });
  }
}
