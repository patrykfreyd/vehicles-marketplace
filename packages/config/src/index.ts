/**
 * Runtime config loader/validator. Plan 02 owns the real environment
 * variable contract (.env.example, secrets, per-environment behavior);
 * this schema is extended by whichever plan first actually reads a given
 * variable, rather than each app inventing its own ad hoc `process.env`
 * read. Plan 05 (Backend API Foundation) is the first consumer beyond the
 * trivial `NODE_ENV` field Plan 01 proved the pattern with, so it adds the
 * variables `apps/api`/`apps/worker` need to boot: the app-wide
 * environment discriminator, the port apps/api binds to, and the
 * Postgres/Redis/CORS values the health checks and HTTP hardening depend
 * on. Auth/email/AI secrets stay out of this schema until the plan that
 * first uses each (07, 12, 14) adds it — DVLA (10) is the first of these to
 * land.
 */
import { z } from 'zod';

export const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),

  // Project's own environment discriminator — see .env.example and the
  // root README's "APP_ENV vs NODE_ENV" section. App code should branch on
  // this, never on NODE_ENV alone.
  APP_ENV: z.enum(['local', 'test', 'production']).default('local'),

  // Address other services/clients use to reach web/api respectively —
  // distinct from the PORT apps/api binds to below. Used to build the CORS
  // allowlist and (API_URL) as the default base URL for generated clients.
  APP_URL: z.string().url().default('http://localhost:3000'),
  API_URL: z.string().url().default('http://localhost:3001'),

  // Port apps/api actually binds to (see apps/api/src/main.ts).
  PORT: z.coerce.number().int().positive().default(3001),

  // Required, no default: booting without a real Postgres/Redis target
  // should fail loudly rather than silently pointing at nothing.
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  REDIS_URL: z.string().min(1, 'REDIS_URL is required'),

  // Basic-auth credentials gating Swagger UI in Test (see
  // apps/api/src/swagger.ts) — unused (and unnecessary) in Local/Production.
  SWAGGER_USER: z.string().optional(),
  SWAGGER_PASSWORD: z.string().optional(),

  // --- Plan 07 (Authentication & Authorization) ---
  // Better Auth's session/cookie-signing secret. Required, no default — an
  // app booting with a blank secret would sign every session with a
  // well-known empty value, which is worse than failing to boot at all.
  AUTH_SECRET: z.string().min(1, 'AUTH_SECRET is required'),

  // Google OAuth (§11.3 — prep only): left blank until real credentials
  // exist. auth-instance.ts only registers the `google` social provider
  // when both are non-empty, so booting without them is a no-op, not an
  // error — see docs/deployment-runbook.md's setup step for how to obtain
  // real values later.
  GOOGLE_CLIENT_ID: z.string().default(''),
  GOOGLE_CLIENT_SECRET: z.string().default(''),

  // SMTP (§11.1 — prep only, replacing Plan 02's placeholder Resend-shaped
  // `EMAIL_API_KEY`): left blank until a real mailbox/relay exists.
  // EmailService falls back to logging the email instead of sending when
  // SMTP_HOST is unset — see apps/api/src/modules/auth/email/email.service.ts
  // and docs/deployment-runbook.md's setup step.
  SMTP_HOST: z.string().default(''),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: z.string().default(''),
  SMTP_PASSWORD: z.string().default(''),
  SMTP_SECURE: z
    .string()
    .default('false')
    .transform((value) => value === 'true'),
  EMAIL_FROM: z.string().default('Vehicles Marketplace <no-reply@example.co.uk>'),
  EXPO_PUSH_ACCESS_TOKEN: z.string().default(''),

  TWILIO_ACCOUNT_SID: z
    .string()
    .regex(/^(?:AC[0-9a-f]{32})?$/i)
    .default(''),
  TWILIO_AUTH_TOKEN: z.string().default(''),
  TWILIO_VERIFY_SERVICE_SID: z
    .string()
    .regex(/^(?:VA[0-9a-f]{32})?$/i)
    .default(''),
  DEALERPRICING_PROVENANCE_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  DEALERPRICING_API_KEY: z.string().default(''),
  STRIPE_IDENTITY_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  STRIPE_IDENTITY_SECRET_KEY: z.string().default(''),

  // --- Plan 09 (Catalogue Import Tooling & Admin) ---
  // `catalogue enrich`'s AiClient wrapper (§3) — provisionally OpenAI, kept
  // behind that interface so swapping providers later (Plan 14 AI Search)
  // only touches the one concrete implementation. No default: `enrich`
  // fails loudly asking for a key rather than silently calling out with an
  // empty one; every other command works with this unset.
  OPENAI_API_KEY: z.string().default(''),
  // Cheapest model that can reliably follow the structured-output/schema
  // constraints `enrich` needs — overridable without a code change once a
  // cheaper/better option exists.
  OPENAI_MODEL: z.string().default('gpt-4o-mini'),
  // Plan 14: independent from catalogue generation and image classification.
  OPENAI_SEARCH_MODEL: z.string().min(1).default('gpt-5.6-luna'),
  OPENAI_DETAIL_MODEL: z.string().min(1).default('gpt-4o-mini'),
  DVSA_API_KEY: z.string().default(''),
  DVSA_CLIENT_ID: z.string().default(''),
  DVSA_CLIENT_SECRET: z.string().default(''),
  DVSA_TOKEN_URL: z.union([z.literal(''), z.string().url()]).default(''),
  DVSA_SCOPE: z.string().default('https://tapi.dvsa.gov.uk/.default'),
  DVSA_API_BASE_URL: z.string().url().default('https://history.mot.api.gov.uk'),

  // --- Plan 10 (DVLA Vehicle Lookup & Seller Matching) ---
  // DVLA Vehicle Enquiry Service (VES) API key — left blank until DVLA
  // provisioning is complete (open question left unresolved as of this
  // plan; see docs/deployment-runbook.md's setup step). Same
  // config-presence pattern as `SMTP_HOST`/`OPENAI_API_KEY` above:
  // `VehicleLookupModule`'s DvlaClient provider uses the fake, fixture-
  // backed implementation whenever this is blank (Local/Test today, and
  // Production until a real key exists) and only switches to the real HTTP
  // client once it's set — no code change needed either way.
  DVLA_API_KEY: z.string().default(''),
  // DVLA publishes a separate UAT/sandbox host for Test environments before
  // production access is granted — overridable per-environment; defaults to
  // the real VES production endpoint.
  DVLA_API_BASE_URL: z
    .string()
    .url()
    .default('https://driver-vehicle-licensing.api.gov.uk/vehicle-enquiry/v1/vehicles'),

  // Plan 33: Companies House company profile API, using HTTP Basic authentication.
  COMPANIES_HOUSE_API_KEY: z.string().default(''),
  STRIPE_SECRET_KEY: z.string().default(''),
  STRIPE_WEBHOOK_SECRET: z.string().default(''),
  STRIPE_DEALER_STARTER_PRICE_ID: z.string().default(''),
  STRIPE_DEALER_PRO_PRICE_ID: z.string().default(''),
  STRIPE_DEALER_UNLIMITED_PRICE_ID: z.string().default(''),

  // --- Plan 12 (Image Upload & Processing Pipeline) ---
  // Where `LocalStorageService` (packages/storage) reads/writes originals
  // and generated variants — Plan 02's `/data/uploads` on Test/Production,
  // a project-relative path locally (see .env.example). Defaulted rather
  // than required: a missing value shouldn't stop every other module's
  // tests from booting, and Local's default already matches .env.example.
  UPLOAD_ROOT: z.string().min(1).default('./.data/uploads'),
  // Base URL the Local layout above is served from — used to build the
  // public `url` LocalStorageService returns alongside each variant's
  // storage-relative `path`.
  PUBLIC_UPLOAD_URL: z.string().url().default('http://localhost:3001/uploads'),

  // Reused from Plan 09's `OPENAI_API_KEY`/`OPENAI_MODEL` above for
  // `VisionAiClient` (§6) — same config-presence pattern as `DvlaClient`:
  // blank selects the fixture-backed fake, a real key selects the real
  // OpenAI-backed classifier. No separate vision-specific key: one OpenAI
  // account covers both `catalogue enrich` and photo classification.
  OPENAI_VISION_MODEL: z.string().default('gpt-4o-mini'),

  // --- Plan 13 (Search & Filtering) ---
  // postcodes.io (§3/§10.1: confirmed free/keyless/UK-specific for V1) —
  // geocodes a seller's postcode into `Listing.latitude`/`longitude` at
  // listing-creation time. No API key, unlike `DVLA_API_KEY`/
  // `OPENAI_API_KEY` above: `ListingsModule` always wires the real HTTP
  // client, in every environment.
  POSTCODES_IO_BASE_URL: z.string().url().default('https://api.postcodes.io'),
});

export type Env = z.infer<typeof EnvSchema>;

/** Pass owned connection options to BullMQ so queue shutdown closes its sockets. */
export function redisConnectionOptions(value: string) {
  const url = new URL(value);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    username: url.username ? decodeURIComponent(url.username) : undefined,
    password: url.password ? decodeURIComponent(url.password) : undefined,
    db: Number(url.pathname.slice(1) || 0),
    ...(url.protocol === 'rediss:' ? { tls: {} } : {}),
    maxRetriesPerRequest: null,
  };
}

/** Parses and validates `process.env` (or a supplied object) against `EnvSchema`. */
export function loadEnv(env: Record<string, string | undefined> = process.env): Env {
  return EnvSchema.parse(env);
}

export { invalidateResearchCache, researchCacheToken } from './research-cache';
export const NOTIFICATIONS_QUEUE = 'notifications';
