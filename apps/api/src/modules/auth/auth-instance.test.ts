import { describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { db } from '@vehicles-marketplace/db';
import type { PrismaClient } from '@prisma/client';
import type { Redis } from 'ioredis';
import { createAuthInstance } from './auth-instance';
import type { EmailService } from './email/email.service';
import { registrationRequestIp } from './creation-ip';

function buildEnv() {
  return {
    AUTH_SECRET: 'a'.repeat(32),
    APP_URL: 'http://localhost:3000',
    API_URL: 'http://localhost:3001',
    GOOGLE_CLIENT_ID: '',
    GOOGLE_CLIENT_SECRET: '',
  };
}

function buildFakeRedis(): Redis {
  return { incr: vi.fn(), expire: vi.fn() } as unknown as Redis;
}

describe('createAuthInstance', () => {
  it('builds a Better Auth instance exposing a handler and api surface', () => {
    const db = {} as unknown as PrismaClient;
    const emailService = {} as unknown as EmailService;

    const auth = createAuthInstance(buildEnv(), db, emailService, buildFakeRedis());

    expect(typeof auth.handler).toBe('function');
    expect(typeof auth.api.getSession).toBe('function');
    expect(typeof auth.api.signInEmail).toBe('function');
  });

  it('does not register the google provider when credentials are blank (§11.3 prep-only)', () => {
    const auth = createAuthInstance(
      buildEnv(),
      {} as unknown as PrismaClient,
      {} as unknown as EmailService,
      buildFakeRedis(),
    );
    expect(auth.options.socialProviders).toBeUndefined();
  });

  it('registers the google provider once both credentials are set', () => {
    const auth = createAuthInstance(
      { ...buildEnv(), GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'secret' },
      {} as unknown as PrismaClient,
      {} as unknown as EmailService,
      buildFakeRedis(),
    );
    expect(auth.options.socialProviders?.google).toBeDefined();
  });

  it.skipIf(process.env.API_TEST_HAS_REAL_DB !== 'true')(
    'stores the creation IP without returning it to the client',
    async () => {
      const email = `fraud-${randomUUID()}@example.com`;
      const auth = createAuthInstance(
        buildEnv(),
        db,
        { sendVerificationEmail: vi.fn().mockResolvedValue(undefined) } as unknown as EmailService,
        buildFakeRedis(),
      );
      try {
        const response = await registrationRequestIp.run('203.0.113.42', () =>
          auth.api.signUpEmail({
            body: { email, name: 'Fraud fixture', password: 'test-password-1234' },
          }),
        );
        expect(response.user).not.toHaveProperty('registrationIp');
        expect(await db.user.findUnique({ where: { email } })).toMatchObject({
          registrationIp: '203.0.113.42',
        });
      } finally {
        await db.verification.deleteMany({ where: { identifier: email } });
        await db.user.deleteMany({ where: { email } });
      }
    },
  );
});
