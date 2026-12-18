import {
  BadGatewayException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type Redis from 'ioredis';
import type { z } from 'zod';
import type { Env } from '@vehicles-marketplace/config';
import { db } from '@vehicles-marketplace/db';
import type { VehicleHistoryRequestSchema } from '@vehicles-marketplace/validation';
import { REDIS } from '../../common/redis/redis.module';
import { consumeRollingLimit } from '../../common/redis/rolling-limit';
import { getDealerPricingDecode, getDealerPricingProvenance, StripeIdentity } from './providers';

type VehicleHistoryRequest = z.infer<typeof VehicleHistoryRequestSchema>;

@Injectable()
export class PaidVerificationService {
  constructor(
    private readonly config: ConfigService<Env, true>,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  private async limit(key: string) {
    if (!(await consumeRollingLimit(this.redis, key, 60 * 60_000, 5)))
      throw new HttpException(
        'Too many verification requests. Try again later.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
  }

  private async dealerPricing(adminId: string) {
    const key = this.config.get('DEALERPRICING_API_KEY', { infer: true });
    if (!this.config.get('DEALERPRICING_PROVENANCE_ENABLED', { infer: true }) || !key)
      throw new ServiceUnavailableException('Paid vehicle provenance checks are unavailable.');
    await this.limit(`paid-provenance:${adminId}`);
    return key;
  }

  async provenance(adminId: string, input: VehicleHistoryRequest) {
    const key = await this.dealerPricing(adminId);
    return getDealerPricingProvenance(key, { vin: input.vin, vrm: input.registration });
  }

  async decode(adminId: string, input: VehicleHistoryRequest) {
    const key = await this.dealerPricing(adminId);
    return getDealerPricingDecode(key, { vin: input.vin, vrm: input.registration });
  }

  private stripe() {
    const key = this.config.get('STRIPE_IDENTITY_SECRET_KEY', { infer: true });
    if (!this.config.get('STRIPE_IDENTITY_ENABLED', { infer: true }) || !key)
      throw new ServiceUnavailableException('Seller identity checks are unavailable.');
    return new StripeIdentity(key);
  }

  private async storedSessionId(userId: string) {
    const user = await db.user.findUniqueOrThrow({
      where: { id: userId },
      select: { stripeIdentitySessionId: true },
    });
    return user.stripeIdentitySessionId;
  }

  private sessionResult(session: Awaited<ReturnType<StripeIdentity['create']>>, userId: string) {
    if (session.client_reference_id !== userId)
      throw new BadGatewayException('The verification provider returned the wrong session.');
    return { status: session.status, liveMode: session.livemode };
  }

  async identityStatus(userId: string) {
    const stripe = this.stripe();
    const id = await this.storedSessionId(userId);
    const session = id ? await stripe.retrieve(id) : null;
    return session
      ? this.sessionResult(session, userId)
      : { status: 'not_started' as const, liveMode: null };
  }

  async startIdentity(userId: string) {
    const stripe = this.stripe();
    const id = await this.storedSessionId(userId);
    const existing = id ? await stripe.retrieve(id) : null;
    if (existing && existing.status !== 'canceled') {
      return { ...this.sessionResult(existing, userId), url: existing.url ?? null };
    }
    if (existing) this.sessionResult(existing, userId);
    await this.limit(`paid-identity:${userId}`);
    const session = await stripe.create(userId, id);
    const status = this.sessionResult(session, userId);
    const changed = await db.user.updateMany({
      where: { id: userId, stripeIdentitySessionId: id },
      data: { stripeIdentitySessionId: session.id },
    });
    if (!changed.count && (await this.storedSessionId(userId)) !== session.id)
      throw new BadGatewayException('The verification session changed. Try again.');
    return { ...status, url: session.url ?? null };
  }
}
