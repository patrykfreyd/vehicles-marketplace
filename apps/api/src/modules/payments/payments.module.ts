import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DealerBillingService } from './dealer-billing.service';
import { PaymentsController } from './payments.controller';
import { PurchasesService } from './purchases.service';
import { StripeService } from './stripe.service';
import { WebhookService } from './webhook.service';

@Module({
  imports: [AuthModule],
  controllers: [PaymentsController],
  providers: [StripeService, PurchasesService, DealerBillingService, WebhookService],
})
export class PaymentsModule {}
