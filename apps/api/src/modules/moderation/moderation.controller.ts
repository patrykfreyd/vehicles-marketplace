import { Body, Controller, Delete, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { createZodDto, ZodResponse } from 'nestjs-zod';
import {
  BlockedUserSchema,
  ModerationAppealRequestSchema,
  ModerationAppealSchema,
  ModerationDecisionSchema,
  ModerationHistorySchema,
  ModerationQueueQuerySchema,
  ModerationQueueSchema,
  ModerationSuccessSchema,
  ModerationSourceSchema,
  ReportEntityTypeSchema,
  ReportRequestSchema,
  type CurrentUser as User,
} from '@vehicles-marketplace/validation';
import { z } from 'zod';
import { AdminGuard } from '../auth/admin.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { Public } from '../auth/public.decorator';
import { ModerationService } from './moderation.service';

class ReportDto extends createZodDto(ReportRequestSchema) {}
class SuccessDto extends createZodDto(ModerationSuccessSchema) {}
class BlockedDto extends createZodDto(BlockedUserSchema) {}
class QueueQueryDto extends createZodDto(ModerationQueueQuerySchema) {}
class QueueDto extends createZodDto(ModerationQueueSchema) {}
class DecisionDto extends createZodDto(ModerationDecisionSchema) {}
class HistoryDto extends createZodDto(ModerationHistorySchema) {}
class AppealDto extends createZodDto(ModerationAppealRequestSchema) {}
class AppealItemDto extends createZodDto(ModerationAppealSchema) {}
class DecisionParams extends createZodDto(
  z.object({ source: ModerationSourceSchema, id: z.string().min(1) }),
) {}
class HistoryParams extends createZodDto(
  z.object({ entityType: ReportEntityTypeSchema, entityId: z.string().min(1) }),
) {}

@Controller()
export class ModerationController {
  constructor(private readonly service: ModerationService) {}

  @Post('reports')
  @ZodResponse({ status: 201, type: SuccessDto })
  report(@CurrentUser() user: User, @Body() input: ReportDto) {
    return this.service.report(user.id, input);
  }

  @Post('users/:id/block')
  @ZodResponse({ status: 201, type: SuccessDto })
  block(@CurrentUser() user: User, @Param('id') id: string) {
    return this.service.block(user.id, id);
  }

  @Delete('users/:id/block')
  @ZodResponse({ status: 200, type: SuccessDto })
  unblock(@CurrentUser() user: User, @Param('id') id: string) {
    return this.service.unblock(user.id, id);
  }

  @Get('users/me/blocked')
  @ZodResponse({ status: 200, type: [BlockedDto] })
  blocked(@CurrentUser() user: User) {
    return this.service.blocked(user.id);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60 * 60 * 1000 } })
  @Post('moderation/appeals')
  @ZodResponse({ status: 201, type: SuccessDto })
  appeal(@Body() input: AppealDto) {
    return this.service.appeal(input);
  }
}

@Controller('admin/moderation')
@UseGuards(AdminGuard)
export class ModerationAdminController {
  constructor(private readonly service: ModerationService) {}

  @Get()
  @ZodResponse({ status: 200, type: QueueDto })
  queue(@Query() query: QueueQueryDto) {
    return this.service.queue(query);
  }

  @Get('history/:entityType/:entityId')
  @ZodResponse({ status: 200, type: HistoryDto })
  history(@Param() { entityType, entityId }: HistoryParams) {
    return this.service.history(entityType, entityId);
  }

  @Post(':source/:id/decision')
  @ZodResponse({ status: 201, type: SuccessDto })
  decide(
    @CurrentUser() user: User,
    @Param() { source, id }: DecisionParams,
    @Body() input: DecisionDto,
  ) {
    return this.service.decide(user.id, source, id, input);
  }

  @Get('appeals')
  @ZodResponse({ status: 200, type: [AppealItemDto] })
  appeals() {
    return this.service.appeals();
  }

  @Post('appeals/:id/review')
  @ZodResponse({ status: 201, type: SuccessDto })
  review(@CurrentUser() user: User, @Param('id') id: string) {
    return this.service.reviewAppeal(user.id, id);
  }
}
