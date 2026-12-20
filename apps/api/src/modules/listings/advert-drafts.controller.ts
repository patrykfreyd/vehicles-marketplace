import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Ip,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { createZodDto, ZodResponse } from 'nestjs-zod';
import { z } from 'zod';
import {
  AdvertStepSchema,
  DraftOptionSchema,
  DraftOptionsQuerySchema,
  DraftStartSchema,
  DraftStateSchema,
  DraftVehicleSchema,
  type CurrentUser as User,
} from '@vehicles-marketplace/validation';
import { CurrentUser } from '../auth/current-user.decorator';
import { EmailVerifiedGuard } from '../auth/email-verified.guard';
import { AdvertDraftsService } from './advert-drafts.service';
import { normalizeCreationIp } from '../auth/creation-ip';

class StartDraftDto extends createZodDto(DraftStartSchema) {}
class DraftStateDto extends createZodDto(DraftStateSchema) {}
class DraftVehicleDto extends createZodDto(DraftVehicleSchema) {}
class DraftOptionsDto extends createZodDto(DraftOptionsQuerySchema) {}
class DraftOptionDto extends createZodDto(DraftOptionSchema) {}
class CompleteDraftStepDto extends createZodDto(z.object({ step: AdvertStepSchema })) {}

@Controller('listings')
export class AdvertDraftsController {
  constructor(private readonly drafts: AdvertDraftsService) {}

  @Post('drafts')
  @UseGuards(EmailVerifiedGuard)
  @ZodResponse({ status: 201, type: DraftStateDto })
  start(@CurrentUser() user: User, @Body() body: StartDraftDto, @Ip() ip?: string) {
    return this.drafts.start(
      user,
      body.attemptId,
      body.lookupId,
      normalizeCreationIp(ip),
      body.dealerId,
    );
  }

  @Get('wizard/options')
  @UseGuards(EmailVerifiedGuard)
  @ZodResponse({ status: 200, type: [DraftOptionDto] })
  options(@Query() query: DraftOptionsDto) {
    return this.drafts.options(query);
  }

  @Get(':id/wizard')
  @ZodResponse({ status: 200, type: DraftStateDto })
  get(@CurrentUser() user: User, @Param('id') id: string) {
    return this.drafts.get(user, id);
  }

  @Patch(':id/wizard/vehicle')
  @UseGuards(EmailVerifiedGuard)
  @ZodResponse({ status: 200, type: DraftStateDto })
  saveVehicle(@CurrentUser() user: User, @Param('id') id: string, @Body() body: DraftVehicleDto) {
    return this.drafts.saveVehicle(user, id, body.registration, body.derivativeId);
  }

  @Patch(':id/wizard')
  @UseGuards(EmailVerifiedGuard)
  @ZodResponse({ status: 200, type: DraftStateDto })
  complete(@CurrentUser() user: User, @Param('id') id: string, @Body() body: CompleteDraftStepDto) {
    return this.drafts.complete(user, id, body.step);
  }

  @Delete(':id')
  @UseGuards(EmailVerifiedGuard)
  @HttpCode(204)
  discard(@CurrentUser() user: User, @Param('id') id: string) {
    return this.drafts.discard(user, id);
  }
}
