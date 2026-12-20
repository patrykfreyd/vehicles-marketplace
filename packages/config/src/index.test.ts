import { describe, expect, it } from 'vitest';
import { loadEnv, redisConnectionOptions } from './index';

const validEnv = {
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/marketplace',
  REDIS_URL: 'redis://localhost:6379',
  AUTH_SECRET: 'a-very-secret-value',
};

it('preserves Redis authentication, database and TLS when handing connections to BullMQ', () => {
  expect(redisConnectionOptions('rediss://user:p%40ss@cache.example:6380/2')).toEqual({
    host: 'cache.example',
    port: 6380,
    username: 'user',
    password: 'p@ss',
    db: 2,
    tls: {},
    maxRetriesPerRequest: null,
  });
});

describe('loadEnv', () => {
  it('applies every default when only the required fields are set', () => {
    expect(loadEnv(validEnv)).toEqual({
      NODE_ENV: 'development',
      OPENAI_DETAIL_MODEL: 'gpt-4o-mini',
      DVSA_API_KEY: '',
      DVSA_CLIENT_ID: '',
      DVSA_CLIENT_SECRET: '',
      DVSA_TOKEN_URL: '',
      DVSA_SCOPE: 'https://tapi.dvsa.gov.uk/.default',
      DVSA_API_BASE_URL: 'https://history.mot.api.gov.uk',
      APP_ENV: 'local',
      APP_URL: 'http://localhost:3000',
      API_URL: 'http://localhost:3001',
      PORT: 3001,
      GOOGLE_CLIENT_ID: '',
      GOOGLE_CLIENT_SECRET: '',
      SMTP_HOST: '',
      SMTP_PORT: 587,
      SMTP_USER: '',
      SMTP_PASSWORD: '',
      SMTP_SECURE: false,
      EMAIL_FROM: 'Vehicles Marketplace <no-reply@example.co.uk>',
      EXPO_PUSH_ACCESS_TOKEN: '',
      TWILIO_ACCOUNT_SID: '',
      TWILIO_AUTH_TOKEN: '',
      TWILIO_VERIFY_SERVICE_SID: '',
      DEALERPRICING_PROVENANCE_ENABLED: false,
      DEALERPRICING_API_KEY: '',
      STRIPE_IDENTITY_ENABLED: false,
      STRIPE_IDENTITY_SECRET_KEY: '',
      STRIPE_SECRET_KEY: '',
      STRIPE_WEBHOOK_SECRET: '',
      STRIPE_DEALER_STARTER_PRICE_ID: '',
      STRIPE_DEALER_PRO_PRICE_ID: '',
      STRIPE_DEALER_UNLIMITED_PRICE_ID: '',
      OPENAI_API_KEY: '',
      OPENAI_MODEL: 'gpt-4o-mini',
      OPENAI_SEARCH_MODEL: 'gpt-5.6-luna',
      COMPANIES_HOUSE_API_KEY: '',
      DVLA_API_KEY: '',
      DVLA_API_BASE_URL: 'https://driver-vehicle-licensing.api.gov.uk/vehicle-enquiry/v1/vehicles',
      UPLOAD_ROOT: './.data/uploads',
      PUBLIC_UPLOAD_URL: 'http://localhost:3001/uploads',
      OPENAI_VISION_MODEL: 'gpt-4o-mini',
      POSTCODES_IO_BASE_URL: 'https://api.postcodes.io',
      ...validEnv,
    });
  });

  it('passes through an OPENAI_MODEL override', () => {
    expect(loadEnv({ ...validEnv, OPENAI_MODEL: 'gpt-5-nano' }).OPENAI_MODEL).toBe('gpt-5-nano');
  });

  it('requires AUTH_SECRET', () => {
    expect(() =>
      loadEnv({ DATABASE_URL: validEnv.DATABASE_URL, REDIS_URL: validEnv.REDIS_URL }),
    ).toThrow();
  });

  it('coerces SMTP_SECURE from the string "true"', () => {
    expect(loadEnv({ ...validEnv, SMTP_SECURE: 'true' }).SMTP_SECURE).toBe(true);
  });

  it('passes through valid overrides', () => {
    const env = loadEnv({
      ...validEnv,
      NODE_ENV: 'production',
      APP_ENV: 'production',
      PORT: '8080',
    });
    expect(env.NODE_ENV).toBe('production');
    expect(env.APP_ENV).toBe('production');
    expect(env.PORT).toBe(8080);
  });

  it('rejects an invalid NODE_ENV', () => {
    expect(() => loadEnv({ ...validEnv, NODE_ENV: 'bogus' })).toThrow();
  });

  it('rejects an invalid APP_ENV', () => {
    expect(() => loadEnv({ ...validEnv, APP_ENV: 'staging' })).toThrow();
  });

  it('requires DATABASE_URL', () => {
    expect(() => loadEnv({ REDIS_URL: validEnv.REDIS_URL })).toThrow();
  });

  it('requires REDIS_URL', () => {
    expect(() => loadEnv({ DATABASE_URL: validEnv.DATABASE_URL })).toThrow();
  });

  it('rejects a non-URL APP_URL', () => {
    expect(() => loadEnv({ ...validEnv, APP_URL: 'not-a-url' })).toThrow();
  });
});
