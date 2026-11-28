import { Body, Controller, Get, HttpCode, Post, Query, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { createZodDto, ZodResponse } from 'nestjs-zod';
import {
  CompareQuerySchema,
  CompareResponseSchema,
  CompareVerdictRequestSchema,
  CompareVerdictResponseSchema,
} from '@vehicles-marketplace/validation';
import { EmailVerifiedGuard } from '../auth/email-verified.guard';
import { Public } from '../auth/public.decorator';
import { CompareService } from './compare.service';

class CompareQueryDto extends createZodDto(CompareQuerySchema) {}
class CompareDto extends createZodDto(CompareResponseSchema) {}
class VerdictRequestDto extends createZodDto(CompareVerdictRequestSchema) {}
class VerdictDto extends createZodDto(CompareVerdictResponseSchema) {}

@Controller('compare')
export class CompareController {
  constructor(private readonly service: CompareService) {}

  @Public()
  @Get()
  @ZodResponse({ status: 200, type: CompareDto })
  async compare(@Query() query: CompareQueryDto) {
    const { listingIds, originLatitude, originLongitude } = query;
    const origin =
      originLatitude !== undefined && originLongitude !== undefined
        ? { originLatitude, originLongitude }
        : undefined;
    return { vehicles: await this.service.vehicles(listingIds.split(','), origin) };
  }

  @Post('verdict')
  @HttpCode(200)
  @UseGuards(EmailVerifiedGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ZodResponse({ status: 200, type: VerdictDto })
  verdict(@Body() body: VerdictRequestDto) {
    return this.service.verdict(body.listingIds);
  }
}
