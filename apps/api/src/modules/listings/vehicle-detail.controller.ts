import { Body, Controller, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { createZodDto, ZodResponse } from 'nestjs-zod';
import {
  AskVehicleAiRequestSchema,
  AskVehicleAiResponseSchema,
  PriceAssessmentSchema,
  VehicleDetailResponseSchema,
  SearchResponseSchema,
  type CurrentUser as User,
} from '@vehicles-marketplace/validation';
import { CurrentUser } from '../auth/current-user.decorator';
import { EmailVerifiedGuard } from '../auth/email-verified.guard';
import { VehicleDetailService } from './vehicle-detail.service';
import { VehicleAiThrottleGuard } from './vehicle-ai-throttle.guard';

class DetailDto extends createZodDto(VehicleDetailResponseSchema) {}
class PriceAssessmentDto extends createZodDto(PriceAssessmentSchema) {}
class SimilarDto extends createZodDto(SearchResponseSchema) {}
class AskRequestDto extends createZodDto(AskVehicleAiRequestSchema) {}
class AskResponseDto extends createZodDto(AskVehicleAiResponseSchema) {}
@Controller('listings')
export class VehicleDetailController {
  constructor(private readonly service: VehicleDetailService) {}
  @Get(':id/detail')
  @ZodResponse({ status: 200, type: DetailDto })
  detail(@CurrentUser() user: User, @Param('id') id: string) {
    return this.service.detail(user, id);
  }
  @Get(':id/price-assessment')
  @ZodResponse({ status: 200, type: PriceAssessmentDto })
  priceAssessment(@CurrentUser() user: User, @Param('id') id: string) {
    return this.service.priceAssessment(user, id);
  }
  @Get(':id/similar')
  @ZodResponse({ status: 200, type: SimilarDto })
  similar(@CurrentUser() user: User, @Param('id') id: string) {
    return this.service.similar(user, id);
  }
  @Post(':id/ask-ai')
  @HttpCode(200)
  @UseGuards(EmailVerifiedGuard, VehicleAiThrottleGuard)
  @ZodResponse({ status: 200, type: AskResponseDto })
  ask(@CurrentUser() user: User, @Param('id') id: string, @Body() body: AskRequestDto) {
    return this.service.ask(user, id, body.question);
  }
}
