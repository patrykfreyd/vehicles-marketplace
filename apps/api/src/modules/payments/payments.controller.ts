import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { createZodDto, ZodResponse } from 'nestjs-zod';
import type { Request } from 'express';
import { z } from 'zod';
import {
  CheckoutSchema,
  DealerBillingSchema,
  DealerCheckoutInputSchema,
  DealerPlanSchema,
  PromotionPackageSchema,
  PurchaseInputSchema,
  PurchaseQuerySchema,
  PurchaseSchema,
  type CurrentUser as User,
} from '@vehicles-marketplace/validation';
import { AdminGuard } from '../auth/admin.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { EmailVerifiedGuard } from '../auth/email-verified.guard';
import { Public } from '../auth/public.decorator';
import { DealerBillingService } from './dealer-billing.service';
import { PurchasesService } from './purchases.service';
import { WebhookService } from './webhook.service';

class PackageDto extends createZodDto(PromotionPackageSchema) {}
class PurchaseInput extends createZodDto(PurchaseInputSchema) {}
class PurchaseDto extends createZodDto(PurchaseSchema) {}
class PurchaseQuery extends createZodDto(PurchaseQuerySchema) {}
class CheckoutDto extends createZodDto(CheckoutSchema) {}
class BillingDto extends createZodDto(DealerBillingSchema) {}
class DealerPlanDto extends createZodDto(DealerPlanSchema) {}
class DealerCheckoutInput extends createZodDto(DealerCheckoutInputSchema) {}
class WebhookDto extends createZodDto(z.object({ received: z.boolean() })) {}

@Controller()
export class PaymentsController {
  constructor(
    private readonly purchases: PurchasesService,
    private readonly billing: DealerBillingService,
    private readonly webhook: WebhookService,
  ) {}

  @Public()
  @Get('promotion-packages')
  @ZodResponse({ status: 200, type: [PackageDto] })
  packages() {
    return this.purchases.packages();
  }

  @Public()
  @Get('dealer-plans')
  @ZodResponse({ status: 200, type: [DealerPlanDto] })
  plans() {
    return this.billing.plans();
  }

  @Post('purchases')
  @UseGuards(EmailVerifiedGuard)
  @ZodResponse({ status: 201, type: CheckoutDto })
  checkout(@CurrentUser() user: User, @Body() input: PurchaseInput) {
    return this.purchases.checkout(user, input);
  }

  @Get('purchases')
  @ZodResponse({ status: 200, type: [PurchaseDto] })
  list(@CurrentUser() user: User, @Query() query: PurchaseQuery) {
    return this.purchases.list(user.id, query);
  }

  @Post('listings/:id/confirm-availability')
  @UseGuards(EmailVerifiedGuard)
  @ZodResponse({ status: 201, type: PurchaseDto })
  confirm(@CurrentUser() user: User, @Param('id') id: string) {
    return this.purchases.confirmAvailability(user.id, id);
  }

  @Public()
  @SkipThrottle()
  @Post('payments/webhook')
  @HttpCode(200)
  @ZodResponse({ status: 200, type: WebhookDto })
  receive(@Req() request: Request, @Headers('stripe-signature') signature?: string) {
    return this.webhook.receive(request.body as Buffer, signature);
  }

  @Get('dealers/:id/billing')
  @ZodResponse({ status: 200, type: BillingDto })
  dealerBilling(@CurrentUser() user: User, @Param('id') id: string) {
    return this.billing.billing(id, user.id);
  }

  @Post('dealers/:id/billing/checkout')
  @UseGuards(EmailVerifiedGuard)
  @ZodResponse({ status: 201, type: CheckoutDto })
  dealerCheckout(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body() input: DealerCheckoutInput,
  ) {
    return this.billing.checkout(id, user, input.planId);
  }

  @Post('dealers/:id/billing/portal')
  @UseGuards(EmailVerifiedGuard)
  @ZodResponse({ status: 201, type: CheckoutDto })
  portal(@CurrentUser() user: User, @Param('id') id: string) {
    return this.billing.portal(id, user.id);
  }

  @Get('admin/purchases')
  @UseGuards(AdminGuard)
  @ZodResponse({ status: 200, type: [PurchaseDto] })
  adminList() {
    return this.purchases.adminList();
  }

  @Post('admin/purchases/:id/refund')
  @UseGuards(AdminGuard)
  @ZodResponse({ status: 201, type: PurchaseDto })
  refund(@Param('id') id: string) {
    return this.purchases.refund(id);
  }
}
