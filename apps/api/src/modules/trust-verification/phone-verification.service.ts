import { createHmac } from 'node:crypto';
import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type Redis from 'ioredis';
import type { Env } from '@vehicles-marketplace/config';
import { db } from '@vehicles-marketplace/db';
import { isVerifiedSeller } from '@vehicles-marketplace/utils';
import { REDIS } from '../../common/redis/redis.module';
import { consumeRollingLimit } from '../../common/redis/rolling-limit';
import { TwilioVerify } from './providers';

const hour = 60 * 60_000;
const challengeLifetime = 10 * 60_000;

@Injectable()
export class PhoneVerificationService {
  private readonly provider: TwilioVerify;
  private readonly rateLimitSecret: string;

  constructor(
    config: ConfigService<Env, true>,
    @Inject(REDIS) private readonly redis: Redis,
  ) {
    this.provider = new TwilioVerify(
      config.get('TWILIO_ACCOUNT_SID', { infer: true }),
      config.get('TWILIO_AUTH_TOKEN', { infer: true }),
      config.get('TWILIO_VERIFY_SERVICE_SID', { infer: true }),
    );
    this.rateLimitSecret = config.get('AUTH_SECRET', { infer: true });
  }

  async status(userId: string) {
    const user = await db.user.findUniqueOrThrow({
      where: { id: userId },
      select: { emailVerified: true, phoneVerified: true, phoneNumber: true },
    });
    return {
      available: this.provider.available,
      phoneVerified: user.phoneVerified,
      verifiedSeller: isVerifiedSeller(user),
      phoneLastFour: user.phoneNumber?.slice(-4) ?? null,
    };
  }

  async send(userId: string, phoneNumber: string) {
    if (!this.provider.available)
      throw new ServiceUnavailableException('Phone verification is unavailable.');
    const digest = createHmac('sha256', this.rateLimitSecret).update(phoneNumber).digest('hex');
    if (
      !(await consumeRollingLimit(this.redis, `phone-send:user:${userId}`, hour, 5)) ||
      !(await consumeRollingLimit(this.redis, `phone-send:number:${digest}`, hour, 5))
    ) {
      throw new HttpException(
        'Too many verification texts. Try again later.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const expiresAt = new Date(Date.now() + challengeLifetime);
    const sid = await this.provider.send(phoneNumber);
    await db.user.update({
      where: { id: userId },
      data: {
        pendingPhoneNumber: phoneNumber,
        pendingPhoneVerificationSid: sid,
        pendingPhoneVerificationExpiresAt: expiresAt,
      },
    });
  }

  async confirm(userId: string, code: string) {
    if (
      !(await consumeRollingLimit(
        this.redis,
        `phone-confirm:user:${userId}`,
        challengeLifetime,
        10,
      ))
    )
      throw new HttpException(
        'Too many verification attempts. Try again later.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    const user = await db.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        pendingPhoneNumber: true,
        pendingPhoneVerificationSid: true,
        pendingPhoneVerificationExpiresAt: true,
      },
    });
    const {
      pendingPhoneNumber: number,
      pendingPhoneVerificationSid: sid,
      pendingPhoneVerificationExpiresAt: expiresAt,
    } = user;
    const invalid = 'The verification code is incorrect or has expired.';
    if (
      !number ||
      !sid ||
      !expiresAt ||
      expiresAt.getTime() <= Date.now() ||
      !(await this.provider.confirm(sid, code))
    )
      throw new BadRequestException(invalid);
    const result = await db.user.updateMany({
      where: { id: userId, ...user },
      data: {
        phoneNumber: number,
        phoneVerified: true,
        pendingPhoneNumber: null,
        pendingPhoneVerificationSid: null,
        pendingPhoneVerificationExpiresAt: null,
      },
    });
    if (!result.count)
      throw new BadRequestException('A newer phone verification request is active.');
    return this.status(userId);
  }
}
