import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes } from '@nestjs/swagger';
import { createZodDto, ZodResponse } from 'nestjs-zod';
import { z } from 'zod';
import {
  DealerProfileInputSchema,
  DealerProfileSchema,
  DealerMembershipSchema,
  DealerStaffSchema,
  DealerInviteSchema,
  DealerInvitationSchema,
  DealerRoleInputSchema,
  DealerVerifySchema,
  DealerInventorySchema,
  DealerPageQuerySchema,
  DealerReviewPageSchema,
  ReviewInputSchema,
  ReviewReplySchema,
  DealerIdSchema,
  DealerBulkReportSchema,
  DealerPerformanceSchema,
  SearchResponseSchema,
  SearchRequestSchema,
  type CurrentUser as User,
} from '@vehicles-marketplace/validation';
import { CurrentUser, OptionalCurrentUser } from '../auth/current-user.decorator';
import { OptionalAuth } from '../auth/optional-auth.decorator';
import { Public } from '../auth/public.decorator';
import { EmailVerifiedGuard } from '../auth/email-verified.guard';
import { SearchService } from '../search/search.service';
import { BulkUploadService } from './bulk-upload.service';
import { DealerPerformanceService } from './dealer-performance.service';
import { DealersService, publicDealer } from './dealers.service';
import { ReviewsService } from './reviews.service';

class ProfileInput extends createZodDto(DealerProfileInputSchema) {}
class Profile extends createZodDto(DealerProfileSchema) {}
class Membership extends createZodDto(DealerMembershipSchema) {}
class Staff extends createZodDto(DealerStaffSchema) {}
class Invite extends createZodDto(DealerInviteSchema) {}
class Invitation extends createZodDto(DealerInvitationSchema) {}
class RoleInput extends createZodDto(DealerRoleInputSchema) {}
class VerifyInput extends createZodDto(DealerVerifySchema) {}
class Inventory extends createZodDto(DealerInventorySchema) {}
class Page extends createZodDto(DealerPageQuerySchema) {}
class Reviews extends createZodDto(DealerReviewPageSchema) {}
class ReviewInput extends createZodDto(ReviewInputSchema) {}
class Reply extends createZodDto(ReviewReplySchema) {}
class Id extends createZodDto(DealerIdSchema) {}
class Report extends createZodDto(DealerBulkReportSchema) {}
class Performance extends createZodDto(DealerPerformanceSchema) {}
class Stock extends createZodDto(SearchResponseSchema) {}
class Helpful extends createZodDto(z.object({ helpful: z.boolean() })) {}

@Controller('dealers')
export class DealersController {
  constructor(
    private readonly dealers: DealersService,
    private readonly reviews: ReviewsService,
    private readonly search: SearchService,
    private readonly bulk: BulkUploadService,
    private readonly performance: DealerPerformanceService,
  ) {}

  @Post()
  @UseGuards(EmailVerifiedGuard)
  @ZodResponse({ status: 201, type: Profile })
  create(@CurrentUser() user: User, @Body() input: ProfileInput) {
    return this.dealers.create(user, input);
  }

  @Get('me')
  @ZodResponse({ status: 200, type: [Membership] })
  memberships(@CurrentUser() user: User) {
    return this.dealers.memberships(user.id);
  }

  @Get('invitations')
  @ZodResponse({ status: 200, type: [Invitation] })
  invitations(@CurrentUser() user: User) {
    return this.dealers.invitations(user);
  }

  @Post('invitations/:invitationId/accept')
  @UseGuards(EmailVerifiedGuard)
  @ZodResponse({ status: 201, type: Id })
  accept(@CurrentUser() user: User, @Param('invitationId') id: string) {
    return this.dealers.accept(user, id);
  }

  @Public()
  @Get(':id')
  @ZodResponse({ status: 200, type: Profile })
  profile(@Param('id') id: string) {
    return publicDealer(id);
  }

  @Patch(':id')
  @UseGuards(EmailVerifiedGuard)
  @ZodResponse({ status: 200, type: Profile })
  update(@CurrentUser() user: User, @Param('id') id: string, @Body() input: ProfileInput) {
    return this.dealers.update(id, user.id, input);
  }

  @Post(':id/verify')
  @UseGuards(EmailVerifiedGuard)
  @ZodResponse({ status: 201, type: Profile })
  verify(@CurrentUser() user: User, @Param('id') id: string, @Body() input: VerifyInput) {
    return this.dealers.verify(id, user.id, input.companyNumber);
  }

  @Get(':id/staff')
  @ZodResponse({ status: 200, type: [Staff] })
  staff(@CurrentUser() user: User, @Param('id') id: string) {
    return this.dealers.staff(id, user.id);
  }

  @Post(':id/invitations')
  @UseGuards(EmailVerifiedGuard)
  @ZodResponse({ status: 201, type: Invitation })
  invite(@CurrentUser() user: User, @Param('id') id: string, @Body() input: Invite) {
    return this.dealers.invite(id, user.id, input);
  }

  @Get(':id/invitations')
  @ZodResponse({ status: 200, type: [Invitation] })
  dealerInvitations(@CurrentUser() user: User, @Param('id') id: string) {
    return this.dealers.dealerInvitations(id, user.id);
  }

  @UseGuards(EmailVerifiedGuard)
  @Delete(':id/invitations/:invitationId')
  @ZodResponse({ status: 200, type: Id })
  revoke(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Param('invitationId') invitationId: string,
  ) {
    return this.dealers.revokeInvitation(id, user.id, invitationId);
  }

  @UseGuards(EmailVerifiedGuard)
  @Patch(':id/staff/:userId')
  @ZodResponse({ status: 200, type: Id })
  changeRole(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Param('userId') target: string,
    @Body() input: RoleInput,
  ) {
    return this.dealers.manageStaff(id, user.id, target, input.role);
  }

  @UseGuards(EmailVerifiedGuard)
  @Delete(':id/staff/:userId')
  @ZodResponse({ status: 200, type: Id })
  removeStaff(@CurrentUser() user: User, @Param('id') id: string, @Param('userId') target: string) {
    return this.dealers.manageStaff(id, user.id, target);
  }

  @Get(':id/inventory')
  @ZodResponse({ status: 200, type: Inventory })
  inventory(@CurrentUser() user: User, @Param('id') id: string, @Query() q: Page) {
    return this.dealers.inventory(id, user.id, q.page);
  }

  @Public()
  @OptionalAuth()
  @Get(':id/stock')
  @ZodResponse({ status: 200, type: Stock })
  stock(@OptionalCurrentUser() user: User | undefined, @Param('id') id: string, @Query() q: Page) {
    return this.search.search(
      SearchRequestSchema.parse({ dealerId: id, page: q.page, sort: 'NEWEST' }),
      undefined,
      undefined,
      user?.id,
    );
  }

  @Public()
  @OptionalAuth()
  @Get(':id/reviews')
  @ZodResponse({ status: 200, type: Reviews })
  reviewList(
    @OptionalCurrentUser() user: User | undefined,
    @Param('id') id: string,
    @Query() q: Page,
  ) {
    return this.reviews.list(id, user?.id, q.page);
  }

  @Put(':id/reviews/me')
  @UseGuards(EmailVerifiedGuard)
  @ZodResponse({ status: 200, type: Id })
  saveReview(@CurrentUser() user: User, @Param('id') id: string, @Body() input: ReviewInput) {
    return this.reviews.save(id, user.id, input);
  }

  @Delete(':id/reviews/:reviewId')
  @ZodResponse({ status: 200, type: Id })
  deleteReview(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Param('reviewId') reviewId: string,
  ) {
    return this.reviews.remove(id, user.id, reviewId);
  }

  @Put(':id/reviews/:reviewId/reply')
  @UseGuards(EmailVerifiedGuard)
  @ZodResponse({ status: 200, type: Id })
  reply(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Param('reviewId') reviewId: string,
    @Body() input: Reply,
  ) {
    return this.reviews.reply(id, user.id, reviewId, input.reply);
  }

  @Put(':id/reviews/:reviewId/helpful')
  @UseGuards(EmailVerifiedGuard)
  @ZodResponse({ status: 200, type: Id })
  helpful(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Param('reviewId') reviewId: string,
    @Body() input: Helpful,
  ) {
    return this.reviews.helpful(id, user.id, reviewId, input.helpful);
  }

  @Post(':id/bulk-upload')
  @UseGuards(EmailVerifiedGuard)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 2 * 1024 * 1024 } }))
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @ZodResponse({ status: 201, type: Id })
  upload(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.bulk.start(id, user.id, file);
  }

  @Get(':id/bulk-upload')
  @ZodResponse({ status: 200, type: [Id] })
  uploads(@CurrentUser() user: User, @Param('id') id: string) {
    return this.bulk.history(id, user.id);
  }

  @Get(':id/bulk-upload/:uploadId')
  @ZodResponse({ status: 200, type: Report })
  report(@CurrentUser() user: User, @Param('id') id: string, @Param('uploadId') uploadId: string) {
    return this.bulk.report(id, user.id, uploadId);
  }

  @Get(':id/performance')
  @ZodResponse({ status: 200, type: Performance })
  rollup(@CurrentUser() user: User, @Param('id') id: string) {
    return this.performance.rollup(id, user.id);
  }
}
