import { Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from '@nestjs/common';
import type { CurrentUser as User } from '@vehicles-marketplace/validation';
import {
  CounterOfferSchema,
  CreateOfferSchema,
  CreateViewingSchema,
  MessageSchema,
  OfferCreatedSchema,
  RecordViewingOutcomeSchema,
  SuggestViewingTimeSchema,
  ViewingEntrySchema,
  ViewingsQuerySchema,
} from '@vehicles-marketplace/validation';
import { createZodDto, ZodResponse } from 'nestjs-zod';
import { CurrentUser } from '../auth/current-user.decorator';
import { EmailVerifiedGuard } from '../auth/email-verified.guard';
import { ArrangementsService } from './arrangements.service';

class CreateOfferDto extends createZodDto(CreateOfferSchema) {}
class CounterOfferDto extends createZodDto(CounterOfferSchema) {}
class CreateViewingDto extends createZodDto(CreateViewingSchema) {}
class SuggestViewingTimeDto extends createZodDto(SuggestViewingTimeSchema) {}
class RecordViewingOutcomeDto extends createZodDto(RecordViewingOutcomeSchema) {}
class ViewingsQueryDto extends createZodDto(ViewingsQuerySchema) {}
class ViewingEntryDto extends createZodDto(ViewingEntrySchema) {}
class ArrangementMessageDto extends createZodDto(MessageSchema) {}
class OfferCreatedDto extends createZodDto(OfferCreatedSchema) {}

@Controller()
export class ArrangementsController {
  constructor(private readonly arrangements: ArrangementsService) {}

  @Post('conversations/:id/offers')
  @UseGuards(EmailVerifiedGuard)
  @ZodResponse({ status: 201, type: OfferCreatedDto })
  createOffer(@CurrentUser() user: User, @Param('id') id: string, @Body() body: CreateOfferDto) {
    return this.arrangements.createOffer(user.id, id, body.amountPence);
  }

  @Post('offers/:id/accept')
  @HttpCode(200)
  @UseGuards(EmailVerifiedGuard)
  @ZodResponse({ status: 200, type: ArrangementMessageDto })
  acceptOffer(@CurrentUser() user: User, @Param('id') id: string) {
    return this.arrangements.respondToOffer(user.id, id, { action: 'accept' });
  }

  @Post('offers/:id/decline')
  @HttpCode(200)
  @UseGuards(EmailVerifiedGuard)
  @ZodResponse({ status: 200, type: ArrangementMessageDto })
  declineOffer(@CurrentUser() user: User, @Param('id') id: string) {
    return this.arrangements.respondToOffer(user.id, id, { action: 'decline' });
  }

  @Post('offers/:id/counter')
  @HttpCode(200)
  @UseGuards(EmailVerifiedGuard)
  @ZodResponse({ status: 200, type: ArrangementMessageDto })
  counterOffer(@CurrentUser() user: User, @Param('id') id: string, @Body() body: CounterOfferDto) {
    return this.arrangements.respondToOffer(user.id, id, { action: 'counter', ...body });
  }

  @Post('offers/:id/accept-counter')
  @HttpCode(200)
  @UseGuards(EmailVerifiedGuard)
  @ZodResponse({ status: 200, type: ArrangementMessageDto })
  acceptCounter(@CurrentUser() user: User, @Param('id') id: string) {
    return this.arrangements.respondToOffer(user.id, id, { action: 'accept-counter' });
  }

  @Post('conversations/:id/viewing-requests')
  @UseGuards(EmailVerifiedGuard)
  @ZodResponse({ status: 201, type: ArrangementMessageDto })
  createViewing(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() body: CreateViewingDto,
  ) {
    return this.arrangements.createViewing(user.id, id, body.proposedAt);
  }

  @Post('viewing-requests/:id/accept')
  @HttpCode(200)
  @UseGuards(EmailVerifiedGuard)
  @ZodResponse({ status: 200, type: ArrangementMessageDto })
  acceptViewing(@CurrentUser() user: User, @Param('id') id: string) {
    return this.arrangements.respondToViewing(user.id, id, { action: 'accept' });
  }

  @Post('viewing-requests/:id/decline')
  @HttpCode(200)
  @UseGuards(EmailVerifiedGuard)
  @ZodResponse({ status: 200, type: ArrangementMessageDto })
  declineViewing(@CurrentUser() user: User, @Param('id') id: string) {
    return this.arrangements.respondToViewing(user.id, id, { action: 'decline' });
  }

  @Post('viewing-requests/:id/suggest-alternative')
  @HttpCode(200)
  @UseGuards(EmailVerifiedGuard)
  @ZodResponse({ status: 200, type: ArrangementMessageDto })
  suggestAlternative(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() body: SuggestViewingTimeDto,
  ) {
    return this.arrangements.respondToViewing(user.id, id, {
      action: 'suggest-alternative',
      ...body,
    });
  }

  @Post('viewing-requests/:id/accept-alternative')
  @HttpCode(200)
  @UseGuards(EmailVerifiedGuard)
  @ZodResponse({ status: 200, type: ArrangementMessageDto })
  acceptAlternative(@CurrentUser() user: User, @Param('id') id: string) {
    return this.arrangements.respondToViewing(user.id, id, { action: 'accept-alternative' });
  }

  @Post('viewing-requests/:id/outcome')
  @HttpCode(200)
  @UseGuards(EmailVerifiedGuard)
  @ZodResponse({ status: 200, type: ArrangementMessageDto })
  viewingOutcome(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() body: RecordViewingOutcomeDto,
  ) {
    return this.arrangements.respondToViewing(user.id, id, { action: 'outcome', ...body });
  }

  @Get('viewings')
  @ZodResponse({ status: 200, type: [ViewingEntryDto] })
  viewings(@CurrentUser() user: User, @Query() query: ViewingsQueryDto) {
    return this.arrangements.viewings(user.id, query.role);
  }
}
