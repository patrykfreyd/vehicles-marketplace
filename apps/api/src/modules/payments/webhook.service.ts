import { BadRequestException, Injectable } from '@nestjs/common';
import { db } from '@vehicles-marketplace/db';
import type Stripe from 'stripe';
import { DealerBillingService } from './dealer-billing.service';
import { PurchasesService, stripeId } from './purchases.service';
import { StripeService } from './stripe.service';

@Injectable()
export class WebhookService {
  constructor(
    private readonly stripe: StripeService,
    private readonly purchases: PurchasesService,
    private readonly billing: DealerBillingService,
  ) {}

  async receive(body: Buffer, signature: string | undefined) {
    const stripe = this.stripe.api;
    if (!signature || !Buffer.isBuffer(body))
      throw new BadRequestException('Missing Stripe signature or raw body.');
    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(body, signature, this.stripe.webhookSecret);
    } catch {
      throw new BadRequestException('Invalid Stripe signature.');
    }
    await db.$transaction(
      async (tx) => {
        const claimed = await tx.stripeEvent.createMany({
          data: { id: event.id },
          skipDuplicates: true,
        });
        if (!claimed.count) return;
        switch (event.type) {
          case 'payment_intent.succeeded':
            await this.purchases.complete(tx, event.data.object);
            break;
          case 'checkout.session.completed':
          case 'checkout.session.async_payment_succeeded':
          case 'checkout.session.async_payment_failed':
          case 'checkout.session.expired':
            if (event.data.object.mode === 'payment')
              await this.purchases.sessionEvent(tx, event.data.object, event.type);
            else if (event.data.object.mode === 'subscription')
              await this.billing.sessionEvent(tx, event.data.object, event.type);
            break;
          case 'customer.subscription.created':
          case 'customer.subscription.updated':
          case 'customer.subscription.deleted':
            await this.billing.subscriptionEvent(tx, event.data.object);
            break;
          case 'invoice.paid':
            await this.purchases.recordInvoice(tx, event.data.object);
            await this.billing.invoiceEvent(tx, event.data.object);
            break;
          case 'invoice.payment_failed':
            await this.billing.invoiceEvent(tx, event.data.object);
            break;
          case 'charge.refunded': {
            const intentId = stripeId(event.data.object.payment_intent);
            if (event.data.object.refunded && intentId)
              await this.purchases.reconcileRefund(tx, intentId);
            break;
          }
          case 'refund.created':
          case 'refund.updated': {
            const refund = event.data.object;
            const intentId = stripeId(refund.payment_intent);
            if (refund.status === 'succeeded' && intentId)
              await this.purchases.reconcileRefund(tx, intentId);
            break;
          }
        }
      },
      { timeout: 60_000 },
    );
    return { received: true };
  }
}
