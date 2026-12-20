import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import Stripe from 'stripe';
import { db } from '@vehicles-marketplace/db';
import type { CurrentUser } from '@vehicles-marketplace/validation';
import { PurchasesService } from './purchases.service';
import { DealerBillingService } from './dealer-billing.service';
import { WebhookService } from './webhook.service';
import type { StripeService } from './stripe.service';
import {
  DAY_MS,
  lockListing,
  refreshPromotionEffects,
  requireDealerCapacity,
} from './promotion-effects';

describe.skipIf(process.env.API_TEST_HAS_REAL_DB !== 'true')(
  'Stripe payment workflow in Postgres',
  () => {
    const prefix = `payment-test-${randomUUID()}`;
    const user: CurrentUser = {
      id: prefix,
      email: `${prefix}@example.test`,
      emailVerified: true,
      displayName: 'Seller',
      isAdmin: false,
    };
    const secret = 'whsec_test_fixture';
    const sdk = new Stripe('sk_test_fixture');
    const createCheckout = vi.fn(async (params: Stripe.Checkout.SessionCreateParams) => ({
      id: `cs_${params.metadata?.purchaseId ?? params.metadata?.dealerSubscriptionId}`,
      status: 'open',
      url: 'https://checkout.stripe.com/test',
      payment_intent: null,
    }));
    const retrieveCheckout = vi.fn(async (id: string) => ({
      id,
      status: 'open',
      url: 'https://checkout.stripe.com/test',
    }));
    const refund = vi.fn(async (params: Stripe.RefundCreateParams) => {
      const purchase = await db.purchase.findUniqueOrThrow({
        where: { stripePaymentIntentId: String(params.payment_intent) },
      });
      return { status: 'succeeded', amount: purchase.amountPence };
    });
    const subscriptionId = `sub_${prefix}`;
    let subscription: object;
    const stripe = {
      webhookSecret: secret,
      appUrl: 'http://localhost:3000',
      dealerPriceId: (id: string) => `price_${id}`,
      api: {
        webhooks: sdk.webhooks,
        checkout: { sessions: { create: createCheckout, retrieve: retrieveCheckout } },
        refunds: { create: refund },
        prices: {
          retrieve: vi.fn(async () => ({
            active: true,
            currency: 'gbp',
            unit_amount: 4900,
            recurring: { interval: 'month', interval_count: 1 },
            tax_behavior: 'exclusive',
          })),
        },
        subscriptions: { retrieve: vi.fn(async () => subscription) },
        invoices: {
          retrieve: vi.fn(async () => ({ hosted_invoice_url: 'https://invoice.stripe.com/test' })),
        },
      },
    } as unknown as StripeService;
    const purchases = new PurchasesService(stripe);
    const billing = new DealerBillingService(stripe);
    const webhooks = new WebhookService(stripe, purchases, billing);
    const eventIds: string[] = [];
    const send = async (
      type: string,
      object: object,
      created = Math.floor(Date.now() / 1000),
      id = `evt_${randomUUID()}`,
    ) => {
      eventIds.push(id);
      const payload = JSON.stringify({ id, type, created, data: { object } });
      return webhooks.receive(
        Buffer.from(payload),
        sdk.webhooks.generateTestHeaderString({ payload, secret }),
      );
    };
    const listing = () => db.listing.findUniqueOrThrow({ where: { id: prefix } });

    beforeAll(async () => {
      await db.user.create({ data: { id: user.id, email: user.email, emailVerified: true } });
      await db.vehicle.create({
        data: { id: prefix, ownerId: user.id, registration: 'YA22XYZ', mileageMiles: 1000 },
      });
      await db.listing.create({
        data: {
          id: prefix,
          vehicleId: prefix,
          sellerId: user.id,
          status: 'LIVE',
          pricePence: 100000,
        },
      });
      await db.dealer.create({
        data: {
          id: prefix,
          businessName: 'Fixture Motors',
          staff: { create: { id: prefix, userId: user.id, role: 'OWNER' } },
        },
      });
    }, 30_000);

    afterAll(async () => {
      await db.stripeEvent.deleteMany({ where: { id: { in: eventIds } } });
      await db.purchase.deleteMany({ where: { userId: user.id } });
      await db.listing.deleteMany({ where: { id: prefix } });
      await db.dealerStaff.deleteMany({ where: { dealerId: prefix } });
      await db.dealer.deleteMany({ where: { id: prefix } });
      await db.vehicle.deleteMany({ where: { id: prefix } });
      await db.user.deleteMany({ where: { id: prefix } });
    }, 30_000);

    it('creates a pending Checkout, confirms only a signed payment, and handles duplicate events and overlapping refunds', async () => {
      const checkout = await purchases.checkout(user, {
        listingId: prefix,
        packageId: 'featured-30',
      });
      const pending = await db.purchase.findUniqueOrThrow({ where: { id: checkout.id } });
      expect(pending.status).toBe('PENDING');
      expect((await listing()).featuredUntil).toBeNull();
      expect(
        (await purchases.checkout(user, { listingId: prefix, packageId: 'featured-30' })).id,
      ).toBe(checkout.id);
      expect(createCheckout).toHaveBeenCalledTimes(1);
      expect(createCheckout.mock.calls[0]?.[0]).toMatchObject({
        automatic_tax: { enabled: true },
        line_items: [{ price_data: { unit_amount: 999, tax_behavior: 'inclusive' } }],
      });

      await send('checkout.session.completed', {
        id: pending.stripeCheckoutId,
        mode: 'payment',
        metadata: { purchaseId: pending.id },
        invoice: 'in_fixture',
        payment_intent: `pi_${pending.id}`,
      });
      expect((await db.purchase.findUniqueOrThrow({ where: { id: pending.id } })).status).toBe(
        'PENDING',
      );
      await expect(webhooks.receive(Buffer.from('{}'), 'invalid')).rejects.toThrow(
        'Invalid Stripe signature',
      );
      const created = Math.floor(Date.now() / 1000);
      const intent = {
        id: `pi_${pending.id}`,
        metadata: { purchaseId: pending.id },
        status: 'succeeded',
        amount_received: 999,
        currency: 'gbp',
      };
      const eventId = `evt_${randomUUID()}`;
      await expect(
        send('payment_intent.succeeded', { ...intent, amount_received: 1 }, created, eventId),
      ).rejects.toThrow('Payment does not match its purchase');
      expect(await db.stripeEvent.count({ where: { id: eventId } })).toBe(0);
      const beforeConfirmation = Date.now();
      await send('payment_intent.succeeded', intent, created, eventId);
      const until = (await listing()).featuredUntil!;
      expect(until.getTime()).toBeGreaterThanOrEqual(beforeConfirmation + 30 * DAY_MS);
      expect(until.getTime()).toBeLessThanOrEqual(Date.now() + 30 * DAY_MS);
      await send('payment_intent.succeeded', intent, created + 1, eventId);
      await send('payment_intent.succeeded', intent, created + 2);
      expect((await listing()).featuredUntil).toEqual(until);
      expect(await db.purchase.findUniqueOrThrow({ where: { id: pending.id } })).toMatchObject({
        status: 'COMPLETED',
        stripeInvoiceUrl: 'https://invoice.stripe.com/test',
        effectUntil: until,
      });
      expect(await db.stripeEvent.count({ where: { id: eventId } })).toBe(1);

      const other = await purchases.checkout(user, { listingId: prefix, packageId: 'featured-30' });
      await send(
        'payment_intent.succeeded',
        { ...intent, id: `pi_${other.id}`, metadata: { purchaseId: other.id } },
        created + 5,
      );
      await purchases.refund(other.id);
      expect((await listing()).featuredUntil).toEqual(until);
      await purchases.refund(pending.id);
      expect((await listing()).featuredUntil).toBeNull();
      expect((await db.purchase.findUniqueOrThrow({ where: { id: pending.id } })).status).toBe(
        'REFUNDED',
      );
      await send('payment_intent.succeeded', intent, created + 10);
      expect((await listing()).featuredUntil).toBeNull();
      expect(refund).toHaveBeenCalledTimes(2);
    }, 30_000);

    it('renews Premium availability and removes its effect when refunded', async () => {
      const { id } = await purchases.checkout(user, { listingId: prefix, packageId: 'premium' });
      await send('payment_intent.succeeded', {
        id: `pi_${id}`,
        metadata: { purchaseId: id },
        status: 'succeeded',
        amount_received: 1999,
        currency: 'gbp',
      });
      await db.$transaction(async (tx) => {
        await lockListing(tx, prefix);
        await tx.purchase.update({ where: { id }, data: { effectUntil: new Date(0) } });
        await refreshPromotionEffects(tx, prefix);
      });
      expect((await listing()).premiumUntil).toBeNull();
      await purchases.confirmAvailability(user.id, prefix);
      expect((await listing()).premiumUntil!.getTime()).toBeGreaterThan(Date.now() + 29 * DAY_MS);
      await purchases.refund(id);
      expect((await listing()).premiumUntil).toBeNull();
    }, 30_000);

    it('activates dealer capacity only after a subscription webhook and tracks cancellation', async () => {
      await expect(db.$transaction((tx) => requireDealerCapacity(tx, prefix))).rejects.toThrow(
        'active dealer subscription',
      );
      const checkout = await billing.checkout(prefix, user, 'starter');
      expect((await billing.billing(prefix, user.id)).subscription?.status).toBe('pending');
      await expect(db.$transaction((tx) => requireDealerCapacity(tx, prefix))).rejects.toThrow(
        'active dealer subscription',
      );
      subscription = {
        id: subscriptionId,
        customer: `cus_${prefix}`,
        status: 'active',
        metadata: { dealerId: prefix, dealerSubscriptionId: checkout.id },
        items: {
          data: [
            {
              price: { id: 'price_starter' },
              quantity: 1,
              current_period_end: Math.floor(Date.now() / 1000) + 86400,
            },
          ],
        },
      };
      await send('customer.subscription.created', subscription);
      expect((await billing.billing(prefix, user.id)).subscription?.status).toBe('active');
      await expect(
        db.$transaction((tx) => requireDealerCapacity(tx, prefix)),
      ).resolves.toBeUndefined();
      subscription = { ...subscription, status: 'canceled' };
      await send('customer.subscription.deleted', subscription);
      await expect(db.$transaction((tx) => requireDealerCapacity(tx, prefix))).rejects.toThrow(
        'active dealer subscription',
      );
    }, 30_000);
  },
);
