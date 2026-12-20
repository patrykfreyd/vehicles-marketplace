import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { db, type Prisma, type Purchase } from '@vehicles-marketplace/db';
import { createId } from '@vehicles-marketplace/utils';
import type { CurrentUser } from '@vehicles-marketplace/validation';
import type Stripe from 'stripe';
import { requireDealerRole } from '../dealers/dealer-access';
import { DAY_MS, lockListing, refreshPromotionEffects } from './promotion-effects';
import { StripeService } from './stripe.service';

export function purchaseResponse(purchase: Purchase) {
  return {
    ...purchase,
    createdAt: purchase.createdAt.toISOString(),
    effectUntil: purchase.effectUntil?.toISOString() ?? null,
  };
}

export function stripeId(value: string | { id: string } | null | undefined) {
  return typeof value === 'string' ? value : value?.id;
}

@Injectable()
export class PurchasesService {
  constructor(private readonly stripe: StripeService) {}

  packages() {
    return db.promotionPackage.findMany({
      where: { active: true, type: { not: 'VEHICLE_HISTORY_CHECK' } },
      orderBy: { pricePence: 'asc' },
    });
  }

  private async ownedListing(tx: Prisma.TransactionClient, listingId: string, userId: string) {
    const listing = await tx.listing.findUnique({ where: { id: listingId } });
    if (!listing) throw new NotFoundException('Listing not found.');
    if (listing.dealerId)
      await requireDealerRole(listing.dealerId, userId, ['OWNER', 'MANAGER'], tx);
    else if (listing.sellerId !== userId) throw new NotFoundException('Listing not found.');
    return listing;
  }

  async checkout(user: CurrentUser, input: { listingId: string; packageId: string }) {
    const stripe = this.stripe.api;
    const purchase = await db.$transaction(async (tx) => {
      await lockListing(tx, input.listingId);
      const listing = await this.ownedListing(tx, input.listingId, user.id);
      if (listing.status !== 'LIVE')
        throw new ConflictException('Publish your advert before purchasing a promotion.');
      const product = await tx.promotionPackage.findUnique({ where: { id: input.packageId } });
      if (
        !product?.active ||
        product.type === 'VEHICLE_HISTORY_CHECK' ||
        !product.durationDays ||
        product.pricePence <= 0
      )
        throw new BadRequestException('This promotion is unavailable.');
      if (product.type === 'PREMIUM') {
        const premium = await tx.purchase.findFirst({
          where: { listingId: listing.id, packageType: 'PREMIUM', status: 'COMPLETED' },
        });
        if (premium)
          throw new ConflictException(
            'You already own Premium for this advert. Confirm availability to renew it.',
          );
      }
      const pending = await tx.purchase.findFirst({
        where: { listingId: listing.id, packageId: product.id, status: 'PENDING' },
      });
      if (pending) {
        if (pending.userId !== user.id)
          throw new ConflictException('Another seller has a checkout in progress for this advert.');
        return pending;
      }
      return tx.purchase.create({
        data: {
          id: createId('pur'),
          userId: user.id,
          dealerId: listing.dealerId,
          listingId: listing.id,
          packageId: product.id,
          packageName: product.name,
          packageType: product.type,
          durationDays: product.durationDays,
          amountPence: product.pricePence,
        },
      });
    });
    const returnUrl = `${this.stripe.appUrl}/my-adverts/${encodeURIComponent(input.listingId)}?payment=${purchase.id}`;
    const session = purchase.stripeCheckoutId
      ? await stripe.checkout.sessions.retrieve(purchase.stripeCheckoutId)
      : await stripe.checkout.sessions.create(
          {
            mode: 'payment',
            customer_email: user.email,
            customer_creation: 'always',
            automatic_tax: { enabled: true },
            billing_address_collection: 'required',
            line_items: [
              {
                quantity: 1,
                price_data: {
                  currency: 'gbp',
                  unit_amount: purchase.amountPence,
                  tax_behavior: 'inclusive',
                  product_data: { name: purchase.packageName },
                },
              },
            ],
            metadata: { purchaseId: purchase.id },
            payment_intent_data: { metadata: { purchaseId: purchase.id } },
            invoice_creation: {
              enabled: true,
              invoice_data: { metadata: { purchaseId: purchase.id } },
            },
            success_url: returnUrl,
            cancel_url: returnUrl,
          },
          { idempotencyKey: `purchase:${purchase.id}` },
        );
    await db.purchase.update({
      where: { id: purchase.id },
      data: {
        stripeCheckoutId: session.id,
        stripePaymentIntentId: stripeId(session.payment_intent),
      },
    });
    if (session.status === 'expired') {
      await db.purchase.updateMany({
        where: { id: purchase.id, status: 'PENDING' },
        data: { status: 'FAILED' },
      });
      throw new ConflictException('This checkout expired. Start a new checkout.');
    }
    if (session.status !== 'open' || !session.url)
      throw new ConflictException(
        'Checkout is awaiting payment confirmation. Refresh your payments shortly.',
      );
    return { id: purchase.id, url: session.url };
  }

  async list(userId: string, query: { listingId?: string; dealerId?: string }) {
    let access: Prisma.PurchaseWhereInput = { userId, dealerId: null };
    if (query.dealerId) {
      await requireDealerRole(query.dealerId, userId, ['OWNER', 'MANAGER']);
      access = { dealerId: query.dealerId };
    }
    if (query.listingId) {
      const listing = await this.ownedListing(db, query.listingId, userId);
      access = listing.dealerId ? { dealerId: listing.dealerId } : { userId, dealerId: null };
    }
    return (
      await db.purchase.findMany({
        where: { ...access, listingId: query.listingId },
        orderBy: { createdAt: 'desc' },
      })
    ).map(purchaseResponse);
  }

  async adminList() {
    return (await db.purchase.findMany({ orderBy: { createdAt: 'desc' }, take: 100 })).map(
      purchaseResponse,
    );
  }

  async confirmAvailability(userId: string, listingId: string) {
    return db.$transaction(async (tx) => {
      await lockListing(tx, listingId);
      const listing = await this.ownedListing(tx, listingId, userId);
      if (listing.status !== 'LIVE')
        throw new ConflictException('Only live adverts can confirm availability.');
      const purchase = await tx.purchase.findFirst({
        where: { listingId, packageType: 'PREMIUM', status: 'COMPLETED' },
      });
      if (!purchase) throw new NotFoundException('No paid Premium package found.');
      const updated = await tx.purchase.update({
        where: { id: purchase.id },
        data: { effectUntil: new Date(Date.now() + (purchase.durationDays ?? 30) * DAY_MS) },
      });
      await refreshPromotionEffects(tx, listingId);
      return purchaseResponse(updated);
    });
  }

  async refund(id: string) {
    const purchase = await db.purchase.findUnique({ where: { id } });
    if (!purchase) throw new NotFoundException('Purchase not found.');
    if (purchase.status === 'REFUNDED') return purchaseResponse(purchase);
    if (purchase.status !== 'COMPLETED' || !purchase.stripePaymentIntentId)
      throw new ConflictException('Only completed purchases can be refunded.');
    const refund = await this.stripe.api.refunds.create(
      { payment_intent: purchase.stripePaymentIntentId, metadata: { purchaseId: id } },
      { idempotencyKey: `refund:${id}` },
    );
    if (refund.status === 'succeeded') {
      await db.$transaction(
        async (tx) => {
          if (refund.amount === purchase.amountPence)
            await this.reverse(tx, purchase.stripePaymentIntentId!);
          else await this.reconcileRefund(tx, purchase.stripePaymentIntentId!);
        },
        { timeout: 60_000 },
      );
    }
    return purchaseResponse(await db.purchase.findUniqueOrThrow({ where: { id } }));
  }

  async complete(tx: Prisma.TransactionClient, intent: Stripe.PaymentIntent) {
    const id = intent.metadata.purchaseId;
    if (!id) return;
    const purchase = await tx.purchase.findUnique({ where: { id } });
    if (!purchase) throw new Error('Payment purchase was not found.');
    if (purchase.listingId) await lockListing(tx, purchase.listingId);
    const current = await tx.purchase.findUniqueOrThrow({ where: { id } });
    if (current.status === 'COMPLETED' || current.status === 'REFUNDED') return;
    if (
      intent.status !== 'succeeded' ||
      intent.currency !== 'gbp' ||
      intent.amount_received !== current.amountPence ||
      (current.stripePaymentIntentId && current.stripePaymentIntentId !== intent.id)
    )
      throw new Error('Payment does not match its purchase.');
    const effectUntil = current.durationDays
      ? new Date(Date.now() + current.durationDays * DAY_MS)
      : null;
    await tx.purchase.update({
      where: { id },
      data: { status: 'COMPLETED', stripePaymentIntentId: intent.id, effectUntil },
    });
    if (current.listingId) await refreshPromotionEffects(tx, current.listingId);
  }

  async sessionEvent(
    tx: Prisma.TransactionClient,
    session: Stripe.Checkout.Session,
    eventType: string,
  ) {
    const id = session.metadata?.purchaseId;
    if (!id) return;
    const purchase = await tx.purchase.findUnique({ where: { id } });
    if (!purchase || (purchase.stripeCheckoutId && purchase.stripeCheckoutId !== session.id))
      return;
    const invoiceId = stripeId(session.invoice);
    const invoice = invoiceId ? await this.stripe.api.invoices.retrieve(invoiceId) : null;
    await tx.purchase.update({
      where: { id },
      data: {
        stripeCheckoutId: session.id,
        stripePaymentIntentId: stripeId(session.payment_intent),
        stripeInvoiceUrl: invoice?.hosted_invoice_url ?? undefined,
      },
    });
    if (
      eventType === 'checkout.session.expired' ||
      eventType === 'checkout.session.async_payment_failed'
    )
      await tx.purchase.updateMany({
        where: { id, status: 'PENDING' },
        data: { status: 'FAILED' },
      });
  }

  async recordInvoice(tx: Prisma.TransactionClient, invoice: Stripe.Invoice) {
    const id = invoice.metadata?.purchaseId;
    if (id && invoice.hosted_invoice_url)
      await tx.purchase.updateMany({
        where: { id },
        data: { stripeInvoiceUrl: invoice.hosted_invoice_url },
      });
  }

  async reconcileRefund(tx: Prisma.TransactionClient, intentId: string) {
    const stripe = this.stripe.api;
    const intent = await stripe.paymentIntents.retrieve(intentId);
    if (!intent.metadata.purchaseId) return;
    let refunded = 0;
    for await (const refund of stripe.refunds.list({ payment_intent: intentId, limit: 100 })) {
      if (refund.status === 'succeeded') refunded += refund.amount;
    }
    if (refunded >= intent.amount_received && intent.amount_received > 0)
      await this.reverse(tx, intentId, intent.metadata.purchaseId);
  }

  async reverse(tx: Prisma.TransactionClient, paymentIntentId: string, purchaseId?: string) {
    const purchase =
      (await tx.purchase.findUnique({
        where: { stripePaymentIntentId: paymentIntentId },
      })) ?? (purchaseId ? await tx.purchase.findUnique({ where: { id: purchaseId } }) : null);
    if (!purchase) return;
    if (purchase.listingId) await lockListing(tx, purchase.listingId);
    const current = await tx.purchase.findUniqueOrThrow({ where: { id: purchase.id } });
    if (current.stripePaymentIntentId && current.stripePaymentIntentId !== paymentIntentId)
      throw new Error('Refund does not match its purchase.');
    await tx.purchase.update({
      where: { id: purchase.id },
      data: { status: 'REFUNDED', effectUntil: null, stripePaymentIntentId: paymentIntentId },
    });
    if (purchase.listingId) await refreshPromotionEffects(tx, purchase.listingId);
  }
}
