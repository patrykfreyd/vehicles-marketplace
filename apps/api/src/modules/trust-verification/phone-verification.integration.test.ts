import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { loadEnv, type Env } from '@vehicles-marketplace/config';
import { db } from '@vehicles-marketplace/db';
import { PhoneVerificationRequestSchema } from '@vehicles-marketplace/validation';
import { PhoneVerificationService } from './phone-verification.service';

const redisUrl = process.env.REDIS_URL;
describe.skipIf(!redisUrl || process.env.API_TEST_HAS_REAL_DB !== 'true')(
  'Phone verification with Postgres and Redis',
  () => {
    const id = `phone-test-${randomUUID()}`;
    const otherId = `${id}-other`;
    const sid = `VE${'1'.repeat(32)}`;
    const phone = PhoneVerificationRequestSchema.parse({
      phoneNumber: '07700 900 123',
    }).phoneNumber;
    let redis: Redis;
    let service: PhoneVerificationService;

    beforeAll(async () => {
      const env = loadEnv({
        ...process.env,
        AUTH_SECRET: id,
        TWILIO_ACCOUNT_SID: `AC${'2'.repeat(32)}`,
        TWILIO_VERIFY_SERVICE_SID: `VA${'3'.repeat(32)}`,
        TWILIO_AUTH_TOKEN: 'fixture',
      });
      redis = new Redis(env.REDIS_URL);
      service = new PhoneVerificationService(new ConfigService<Env, true>(env), redis);
      await db.user.createMany({
        data: [
          { id, email: `${id}@example.test` },
          { id: otherId, email: `${otherId}@example.test`, emailVerified: true },
        ],
      });
    });
    afterEach(() => vi.unstubAllGlobals());
    afterAll(async () => {
      redis?.disconnect();
      await db.user.deleteMany({ where: { id: { in: [id, otherId] } } });
    });

    it('binds provider approval to the requester, verifies both badge requirements and caps texts per number', async () => {
      const provider = vi.fn<typeof fetch>().mockImplementation(async (input, options) => {
        const form = options?.body as URLSearchParams;
        if (String(input).endsWith('/Verifications')) {
          expect(form.get('To')).toBe('+447700900123');
          expect(form.get('Channel')).toBe('sms');
          return Response.json({ sid, status: 'pending' });
        }
        expect(form.get('VerificationSid')).toBe(sid);
        return Response.json({ status: form.get('Code') === '012345' ? 'approved' : 'pending' });
      });
      vi.stubGlobal('fetch', provider);

      expect(await service.status(otherId)).toMatchObject({
        phoneVerified: false,
        verifiedSeller: false,
      });
      await service.send(id, phone);
      await expect(service.confirm(otherId, '012345')).rejects.toThrow('incorrect or has expired');
      await expect(service.confirm(id, '000000')).rejects.toThrow('incorrect or has expired');
      expect(await service.confirm(id, '012345')).toMatchObject({
        phoneVerified: true,
        verifiedSeller: false,
        phoneLastFour: '0123',
      });
      await expect(service.confirm(id, '012345')).rejects.toThrow('incorrect or has expired');
      await db.user.update({ where: { id }, data: { emailVerified: true } });
      expect(await service.status(id)).toMatchObject({ phoneVerified: true, verifiedSeller: true });

      for (let sent = 1; sent < 5; sent++) await service.send(id, phone);
      const calls = provider.mock.calls.length;
      await expect(service.send(otherId, phone)).rejects.toThrow('Too many verification texts');
      expect(provider).toHaveBeenCalledTimes(calls);
    });
  },
);
