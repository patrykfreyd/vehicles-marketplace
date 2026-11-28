import { Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiTooManyRequestsResponse } from '@nestjs/swagger';
import { createZodDto, ZodResponse } from 'nestjs-zod';
import {
  AdvertCompletenessSchema,
  CoverSuggestionSchema,
  DraftAdvertSchema,
  type CurrentUser as User,
} from '@vehicles-marketplace/validation';
import { CurrentUser } from '../auth/current-user.decorator';
import { EmailVerifiedGuard } from '../auth/email-verified.guard';
import { MediaDto } from '../media/dto/media.dto';
import { MediaService } from '../media/media.service';
import { AdvertAssistanceService } from './advert-assistance.service';

class AdvertCopyDto extends createZodDto(DraftAdvertSchema) {}
class AdvertCompletenessDto extends createZodDto(AdvertCompletenessSchema) {}
class CoverSuggestionDto extends createZodDto(CoverSuggestionSchema) {}

@Controller()
export class AdvertAssistanceController {
  constructor(
    private readonly assistance: AdvertAssistanceService,
    private readonly media: MediaService,
  ) {}

  @Post('listings/:id/advert/generate')
  @UseGuards(EmailVerifiedGuard)
  @ApiTooManyRequestsResponse({
    description: '20 advert generations per user and listing in 24 hours',
  })
  @ZodResponse({ status: 200, type: AdvertCopyDto })
  generate(@CurrentUser() user: User, @Param('id') id: string) {
    return this.assistance.generate(user, id, false);
  }

  @Post('listings/:id/advert/regenerate')
  @UseGuards(EmailVerifiedGuard)
  @ApiTooManyRequestsResponse({
    description: '20 advert generations per user and listing in 24 hours',
  })
  @ZodResponse({ status: 200, type: AdvertCopyDto })
  regenerate(@CurrentUser() user: User, @Param('id') id: string) {
    return this.assistance.generate(user, id, true);
  }

  @Get('listings/:id/completeness')
  @ZodResponse({ status: 200, type: AdvertCompletenessDto })
  completeness(@CurrentUser() user: User, @Param('id') id: string) {
    return this.assistance.completeness(user, id);
  }

  @Post('listings/:id/media/suggest-cover')
  @UseGuards(EmailVerifiedGuard)
  @ZodResponse({ status: 200, type: CoverSuggestionDto })
  suggestCover(@CurrentUser() user: User, @Param('id') id: string) {
    return this.assistance.suggestCover(user, id);
  }

  @Patch('media/:id/set-cover')
  @UseGuards(EmailVerifiedGuard)
  @ZodResponse({ status: 200, type: MediaDto })
  setCover(@CurrentUser() user: User, @Param('id') id: string) {
    return this.media.setCover(user, id);
  }
}
