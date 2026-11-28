import { z } from 'zod';
import type { Env } from '@vehicles-marketplace/config';
import type { MotTest } from '@vehicles-marketplace/validation';

const ResponseSchema = z.object({
  motTests: z
    .array(
      z.object({
        motTestNumber: z.string(),
        completedDate: z.string(),
        testResult: z.enum(['PASSED', 'FAILED']),
        odometerValue: z.string().nullable().optional(),
        odometerUnit: z.string().nullable().optional(),
        odometerResultType: z.string().optional(),
        defects: z.array(z.object({ text: z.string(), type: z.string() })).default([]),
      }),
    )
    .default([]),
});
export function parseMotResponse(input: unknown, fetchedAt = new Date().toISOString()): MotTest[] {
  return ResponseSchema.parse(input).motTests.map((t) => {
    const odometer = t.odometerValue?.trim() ? Number(t.odometerValue) : NaN;
    const date = new Date(t.completedDate);
    if (Number.isNaN(date.getTime())) throw new Error('Invalid MOT date');
    return {
      testId: t.motTestNumber,
      testDate: date.toISOString(),
      result: t.testResult === 'PASSED' ? 'PASS' : 'FAIL',
      odometerValue:
        (t.odometerResultType === undefined || t.odometerResultType === 'READ') &&
        Number.isInteger(odometer) &&
        odometer >= 0
          ? odometer
          : null,
      odometerUnit: t.odometerUnit?.toUpperCase() ?? null,
      advisories: t.defects.filter((d) => d.type === 'ADVISORY').map((d) => d.text),
      defects: t.defects.filter((d) => d.type !== 'ADVISORY').map((d) => `${d.type}: ${d.text}`),
      fetchedAt,
    };
  });
}
export interface DvsaMotClient {
  lookup(registration: string): Promise<MotTest[]>;
}
export const MOT_FIXTURE = {
  motTests: [
    {
      motTestNumber: '100000000001',
      completedDate: '2024-03-12T09:00:00.000Z',
      testResult: 'PASSED',
      odometerValue: '24000',
      odometerUnit: 'MI',
      odometerResultType: 'READ',
      defects: [{ type: 'ADVISORY', text: 'Front tyre worn close to legal limit' }],
    },
    {
      motTestNumber: '100000000002',
      completedDate: '2025-03-12T09:00:00.000Z',
      testResult: 'FAILED',
      odometerValue: '31000',
      odometerUnit: 'MI',
      odometerResultType: 'READ',
      defects: [{ type: 'MAJOR', text: 'Headlamp not working' }],
    },
  ],
};
export class FakeDvsaMotClient implements DvsaMotClient {
  async lookup(): Promise<MotTest[]> {
    return parseMotResponse(MOT_FIXTURE);
  }
}
type DvsaConfig = Pick<
  Env,
  | 'DVSA_API_KEY'
  | 'DVSA_CLIENT_ID'
  | 'DVSA_CLIENT_SECRET'
  | 'DVSA_TOKEN_URL'
  | 'DVSA_SCOPE'
  | 'DVSA_API_BASE_URL'
>;
export class HttpDvsaMotClient implements DvsaMotClient {
  private token?: { value: string; expiresAt: number };
  constructor(
    private readonly config: DvsaConfig,
    private readonly request: typeof fetch = fetch,
  ) {}
  async lookup(registration: string): Promise<MotTest[]> {
    if (
      !this.config.DVSA_API_KEY ||
      !this.config.DVSA_TOKEN_URL ||
      !this.config.DVSA_CLIENT_ID ||
      !this.config.DVSA_CLIENT_SECRET
    )
      throw new Error('DVSA is not configured');
    if (!this.token || this.token.expiresAt <= Date.now()) {
      const response = await this.request(this.config.DVSA_TOKEN_URL, {
        method: 'POST',
        signal: AbortSignal.timeout(10_000),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: this.config.DVSA_CLIENT_ID,
          client_secret: this.config.DVSA_CLIENT_SECRET,
          scope: this.config.DVSA_SCOPE,
        }),
      });
      if (!response.ok) throw new Error('DVSA authentication unavailable');
      const auth = z
        .object({ access_token: z.string().min(1), expires_in: z.number().positive() })
        .parse(await response.json());
      this.token = {
        value: auth.access_token,
        expiresAt: Date.now() + Math.max(0, auth.expires_in - 60) * 1000,
      };
    }
    const response = await this.request(
      `${this.config.DVSA_API_BASE_URL}/v1/trade/vehicles/registration/${encodeURIComponent(registration.replace(/\s/g, '').toUpperCase())}`,
      {
        headers: {
          Authorization: `Bearer ${this.token.value}`,
          'X-API-Key': this.config.DVSA_API_KEY,
        },
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (response.status === 401) this.token = undefined;
    if (response.status === 404) return [];
    if (!response.ok) throw new Error('DVSA history unavailable');
    return parseMotResponse(await response.json());
  }
}
export function createDvsaClient(env: DvsaConfig & Pick<Env, 'APP_ENV'>): DvsaMotClient {
  // Fixture records must never be presented as real government history in production.
  return env.APP_ENV !== 'production' && !env.DVSA_API_KEY
    ? new FakeDvsaMotClient()
    : new HttpDvsaMotClient(env);
}
