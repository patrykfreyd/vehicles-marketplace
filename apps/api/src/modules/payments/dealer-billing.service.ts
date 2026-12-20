import {
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { db, type Prisma } from '@vehicles-marketplace/db';
import { createId } from '@vehicles-marketplace/utils';
import type { CurrentUser } from '@vehicles-marketplace/validation';
import type Stripe from 'stripe';
import { lockDealer, requireDealerRole } from '../dealers/dealer-access';
import { stripeId } from './purchases.service';
import { StripeService } from './stripe.service';

const terminalStatuses = ['canceled', 'incomplete_expired', 'expired'];

@Injectable()
export class DealerBillingService {
  constructor(private readonly stripe: StripeService) {}

  plans() {
    return db.dealerPlan.findMany({ where: { active: true }, orderBy: { pricePence: 'asc' } });
  }

  async billing(dealerId: string, userId: string) {
    const staff = await requireDealerRole(dealerId, userId);
    const [plans, subscription, liveCount] = await Promise.all([
      this.plans(),
      db.dealerSubscription.findUnique({ where: { dealerId } }),
      db.listing.count({ where: { dealerId, status: { in: ['LIVE', 'RESERVED'] } } }),
    ]);
    return {
      plans,
      subscription: subscription
        ? {
            ...subscription,
            currentPeriodEnd: subscription.currentPeriodEnd?.toISOString() ?? null,
          }
        : null,
      liveCount,
      canManage: staff.role === 'OWNER',
      canOpenPortal: Boolean(subscription?.stripeCustomerId),
    };
  }

  async checkout(dealerId: string, user: CurrentUser, planId: string) {
    const stripe = this.stripe.api;
    const plan = await db.dealerPlan.findUnique({ where: { id: planId } });
    if (!plan?.active) throw new NotFoundException('Dealer plan not found.');
    const priceId = this.stripe.dealerPriceId(planId);
    if (!priceId)
      throw new ServiceUnavailableException('This subscription is temporarily unavailable.');
    const price = await stripe.prices.retrieve(priceId);
    if (
      !price.active ||
      price.currency !== 'gbp' ||
      price.unit_amount !== plan.pricePence ||
      price.recurring?.interval !== 'month' ||
      price.recurring.interval_count !== 1 ||
      price.tax_behavior !== 'exclusive'
    )
      throw new ServiceUnavailableException('The Stripe price does not match the dealer plan.');
    const subscription = await db.$transaction(async (tx) => {
      await lockDealer(tx, dealerId);
      await requireDealerRole(dealerId, user.id, ['OWNER'], tx);
      const existing = await tx.dealerSubscription.findUnique({ where: { dealerId } });
      if (existing?.status === 'pending') {
        if (existing.planId !== planId)
          throw new ConflictException('Complete or expire your existing checkout first.');
        return existing;
      }
      if (existing && !terminalStatuses.includes(existing.status))
        throw new ConflictException('Manage your existing subscription in the billing portal.');
      const stock = await tx.listing.count({
        where: { dealerId, status: { in: ['LIVE', 'RESERVED'] } },
      });
      if (plan.listingLimit !== null && stock > plan.listingLimit)
        throw new ConflictException(
          'Reduce your live stock or select a plan with a higher allowance.',
        );
      if (existing) await tx.dealerSubscription.delete({ where: { dealerId } });
      return tx.dealerSubscription.create({
        data: {
          id: createId('sub'),
          dealerId,
          planId,
          status: 'pending',
          stripeCustomerId: existing?.stripeCustomerId,
          stripePriceId: priceId,
        },
      });
    });
    const returnUrl = `${this.stripe.appUrl}/dealers/${encodeURIComponent(dealerId)}/manage`;
    const metadata = { dealerId, dealerSubscriptionId: subscription.id };
    const session = subscription.stripeCheckoutId
      ? await stripe.checkout.sessions.retrieve(subscription.stripeCheckoutId)
      : await stripe.checkout.sessions.create(
          {
            mode: 'subscription',
            ...(subscription.stripeCustomerId
              ? {
                  customer: subscription.stripeCustomerId,
                  customer_update: { address: 'auto', name: 'auto' },
                }
              : { customer_email: user.email }),
            automatic_tax: { enabled: true },
            billing_address_collection: 'required',
            tax_id_collection: { enabled: true },
            line_items: [{ price: subscription.stripePriceId ?? priceId, quantity: 1 }],
            metadata,
            subscription_data: { metadata },
            success_url: returnUrl,
            cancel_url: returnUrl,
          },
          { idempotencyKey: `subscription:${subscription.id}` },
        );
    await db.dealerSubscription.updateMany({
      where: { id: subscription.id },
      data: { stripeCheckoutId: session.id },
    });
    if (session.status === 'expired') {
      await db.dealerSubscription.updateMany({
        where: { id: subscription.id, status: 'pending' },
        data: { status: 'expired' },
      });
      throw new ConflictException('Checkout expired. Start a new checkout.');
    }
    if (session.status !== 'open' || !session.url)
      throw new ConflictException(
        'Subscription is awaiting payment confirmation. Refresh billing shortly.',
      );
    return { id: subscription.id, url: session.url };
  }

  async portal(dealerId: string, userId: string) {
    await requireDealerRole(dealerId, userId, ['OWNER']);
    const subscription = await db.dealerSubscription.findUnique({ where: { dealerId } });
    if (!subscription?.stripeCustomerId) throw new NotFoundException('Billing account not found.');
    const portal = await this.stripe.api.billingPortal.sessions.create({
      customer: subscription.stripeCustomerId,
      return_url: `${this.stripe.appUrl}/dealers/${encodeURIComponent(dealerId)}/manage`,
    });
    return { id: portal.id, url: portal.url };
  }

  async sessionEvent(tx: Prisma.TransactionClient, session: Stripe.Checkout.Session, type: string) {
    const id = session.metadata?.dealerSubscriptionId;
    const dealerId = session.metadata?.dealerId;
    if (!id || !dealerId) return;
    await lockDealer(tx, dealerId);
    const current = await tx.dealerSubscription.findUnique({ where: { id } });
    if (!current || current.dealerId !== dealerId) return;
    await tx.dealerSubscription.update({
      where: { id },
      data: {
        stripeCheckoutId: session.id,
        stripeCustomerId: stripeId(session.customer),
        stripeSubscriptionId: stripeId(session.subscription),
        status:
          type === 'checkout.session.expired' && current.status === 'pending'
            ? 'expired'
            : undefined,
      },
    });
    const subscriptionId = stripeId(session.subscription);
    if (subscriptionId)
      await this.sync(tx, await this.stripe.api.subscriptions.retrieve(subscriptionId));
  }

  async subscriptionEvent(tx: Prisma.TransactionClient, eventSubscription: Stripe.Subscription) {
    const dealerId = eventSubscription.metadata.dealerId;
    if (!dealerId) return;
    await lockDealer(tx, dealerId);
    // Read Stripe's current state to tolerate out-of-order subscription events.
    await this.sync(tx, await this.stripe.api.subscriptions.retrieve(eventSubscription.id));
  }

  async invoiceEvent(tx: Prisma.TransactionClient, invoice: Stripe.Invoice) {
    const details = invoice.parent?.subscription_details;
    const dealerId = details?.metadata?.dealerId;
    const subscriptionId = stripeId(details?.subscription);
    if (!dealerId || !subscriptionId) return;
    await lockDealer(tx, dealerId);
    await this.sync(tx, await this.stripe.api.subscriptions.retrieve(subscriptionId));
  }

  private async sync(tx: Prisma.TransactionClient, subscription: Stripe.Subscription) {
    const id = subscription.metadata.dealerSubscriptionId;
    if (!id) return;
    const current = await tx.dealerSubscription.findUnique({ where: { id } });
    if (
      !current ||
      current.dealerId !== subscription.metadata.dealerId ||
      (current.stripeSubscriptionId && current.stripeSubscriptionId !== subscription.id)
    )
      return;
    const item = subscription.items.data[0];
    const plans = await tx.dealerPlan.findMany();
    const plan =
      plans.find((plan) => this.stripe.dealerPriceId(plan.id) === item?.price.id) ??
      (current.stripePriceId === item?.price.id
        ? plans.find((plan) => plan.id === current.planId)
        : undefined);
    if (!plan || subscription.items.data.length !== 1 || item?.quantity !== 1)
      throw new Error('Unknown dealer subscription price.');
    await tx.dealerSubscription.update({
      where: { id },
      data: {
        stripeSubscriptionId: subscription.id,
        stripeCustomerId: stripeId(subscription.customer),
        stripePriceId: item.price.id,
        planId: plan.id,
        status: subscription.status,
        currentPeriodEnd: new Date(item.current_period_end * 1000),
      },
    });
  }
}
