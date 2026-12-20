import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '@vehicles-marketplace/config';
import Stripe from 'stripe';

@Injectable()
export class StripeService {
  private readonly client: Stripe | undefined;

  constructor(private readonly config: ConfigService<Env, true>) {
    const key = config.get('STRIPE_SECRET_KEY', { infer: true });
    if (key) this.client = new Stripe(key, { maxNetworkRetries: 2, timeout: 10_000 });
  }

  get api() {
    if (!this.client || !this.webhookSecret)
      throw new ServiceUnavailableException('Payments are temporarily unavailable.');
    return this.client;
  }

  get webhookSecret() {
    return this.config.get('STRIPE_WEBHOOK_SECRET', { infer: true });
  }

  get appUrl() {
    return this.config.get('APP_URL', { infer: true }).replace(/\/$/, '');
  }

  dealerPriceId(planId: string) {
    const prices: Record<string, string> = {
      starter: this.config.get('STRIPE_DEALER_STARTER_PRICE_ID', { infer: true }),
      pro: this.config.get('STRIPE_DEALER_PRO_PRICE_ID', { infer: true }),
      unlimited: this.config.get('STRIPE_DEALER_UNLIMITED_PRICE_ID', { infer: true }),
    };
    return prices[planId];
  }
}
