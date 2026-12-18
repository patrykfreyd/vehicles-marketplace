import {
  BadGatewayException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { z } from 'zod';

async function providerRequest(url: string, init: RequestInit) {
  try {
    return await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(10_000) });
  } catch {
    throw new ServiceUnavailableException('Could not contact the verification provider.');
  }
}

async function readProviderResponse<T>(response: Response, schema: z.ZodType<T>) {
  if (!response.ok)
    throw new BadGatewayException('The verification provider rejected the request.');
  const result = schema.safeParse(await response.json().catch(() => undefined));
  if (!result.success)
    throw new BadGatewayException('The verification provider returned an invalid response.');
  return result.data;
}

export class TwilioVerify {
  constructor(
    private readonly accountSid: string,
    private readonly authToken: string,
    private readonly serviceSid: string,
  ) {}

  get available() {
    return Boolean(this.accountSid && this.authToken && this.serviceSid);
  }

  private post(endpoint: string, data: Record<string, string>) {
    if (!this.available)
      throw new ServiceUnavailableException('Phone verification is unavailable.');
    const credentials = Buffer.from(`${this.accountSid}:${this.authToken}`).toString('base64');
    return providerRequest(`https://verify.twilio.com/v2/Services/${this.serviceSid}/${endpoint}`, {
      method: 'POST',
      headers: { Authorization: `Basic ${credentials}` },
      body: new URLSearchParams(data),
    });
  }

  async send(phoneNumber: string) {
    const response = await this.post('Verifications', { To: phoneNumber, Channel: 'sms' });
    const result = await readProviderResponse(
      response,
      z.object({ sid: z.string().regex(/^VE[0-9a-f]{32}$/i), status: z.literal('pending') }),
    );
    return result.sid;
  }

  async confirm(sid: string, code: string) {
    const response = await this.post('VerificationCheck', { VerificationSid: sid, Code: code });
    // Twilio deletes challenges after expiry, maximum attempts or approval.
    if (response.status === 404) return false;
    const result = await readProviderResponse(response, z.object({ status: z.string() }));
    return result.status === 'approved';
  }
}

const dealerPricingMeta = z.object({ is_sandbox: z.boolean() });
const dealerPricingProvenance = z.object({
  success: z.literal(true),
  data: z.object({
    provenance: z.object({
      vrm: z.string().nullish(),
      check_date: z.string().nullish(),
      vehicle: z.object({ vin: z.string().nullish() }).nullish(),
      finance: z.object({ has_outstanding_finance: z.boolean().nullish() }).nullish(),
      stolen: z
        .object({
          is_stolen: z.boolean().nullish(),
          police_marked_stolen: z.boolean().nullish(),
          insurer_theft_recorded: z.boolean().nullish(),
        })
        .nullish(),
      write_off: z
        .object({
          is_write_off: z.boolean().nullish(),
          category: z.string().nullish(),
          write_off_records: z
            .array(
              z.object({
                category: z.string().nullish(),
                loss_date: z.string().nullish(),
                status: z.string().nullish(),
              }),
            )
            .nullish(),
        })
        .nullish(),
    }),
  }),
  meta: dealerPricingMeta,
});

const dealerPricingDecode = z.object({
  success: z.literal(true),
  data: z.object({
    vehicle: z.object({
      vrm: z.string().nullish(),
      vin: z.string().nullish(),
      make: z.string().nullish(),
      model: z.string().nullish(),
      year: z.number().int().nullish(),
      v5c_issue_dates: z.array(z.string().min(1)).nullish(),
    }),
  }),
  meta: dealerPricingMeta,
});

type VehicleReference = { vrm?: string; vin?: string };

async function requestDealerPricing<T>(
  endpoint: 'decode' | 'provenance',
  apiKey: string,
  vehicle: VehicleReference,
  schema: z.ZodType<T>,
) {
  const response = await providerRequest(
    `https://www.dealerpricing.co.uk/api/v1/vehicle/${endpoint}`,
    {
      method: 'POST',
      headers: { 'X-API-Key': apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify(vehicle),
    },
  );
  if (response.status === 404) throw new NotFoundException('No vehicle record was found.');
  return readProviderResponse(response, schema);
}

export async function getDealerPricingDecode(apiKey: string, vehicle: VehicleReference) {
  const result = await requestDealerPricing('decode', apiKey, vehicle, dealerPricingDecode);
  const record = result.data.vehicle;
  return {
    registration: record.vrm || null,
    vin: record.vin || null,
    make: record.make || null,
    model: record.model || null,
    year: record.year ?? null,
    v5cIssueDates: record.v5c_issue_dates ?? null,
    sandbox: result.meta.is_sandbox,
  };
}

export async function getDealerPricingProvenance(apiKey: string, vehicle: VehicleReference) {
  const result = await requestDealerPricing('provenance', apiKey, vehicle, dealerPricingProvenance);
  const report = result.data.provenance;
  return {
    registration: report.vrm || null,
    vin: report.vehicle?.vin || null,
    checkedAt: report.check_date || null,
    outstandingFinance: report.finance?.has_outstanding_finance ?? null,
    stolen: report.stolen?.is_stolen ?? null,
    policeMarkedStolen: report.stolen?.police_marked_stolen ?? null,
    insurerTheftRecorded: report.stolen?.insurer_theft_recorded ?? null,
    writtenOff: report.write_off?.is_write_off ?? null,
    writeOffCategory: report.write_off?.category || null,
    writeOffRecords:
      report.write_off?.write_off_records?.map((record) => ({
        category: record.category || null,
        lossDate: record.loss_date || null,
        status: record.status || null,
      })) ?? null,
    sandbox: result.meta.is_sandbox,
  };
}

const stripeSession = z.object({
  id: z.string().regex(/^vs_[a-zA-Z0-9]+$/),
  client_reference_id: z.string().min(1),
  status: z.enum(['requires_input', 'processing', 'verified', 'canceled']),
  livemode: z.boolean(),
  url: z.url({ protocol: /^https$/ }).nullish(),
});
const stripeUrl = 'https://api.stripe.com/v1/identity/verification_sessions';

export class StripeIdentity {
  constructor(private readonly key: string) {}

  async retrieve(id: string) {
    const response = await providerRequest(`${stripeUrl}/${encodeURIComponent(id)}`, {
      headers: { Authorization: `Bearer ${this.key}` },
    });
    // Session IDs from test mode are absent under live credentials.
    if (response.status === 404) return null;
    return readProviderResponse(response, stripeSession);
  }

  async create(userId: string, previousSessionId: string | null) {
    const response = await providerRequest(stripeUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.key}`,
        'Idempotency-Key': `seller-identity-${userId}-${previousSessionId ?? 'first'}`,
      },
      body: new URLSearchParams({
        type: 'document',
        client_reference_id: userId,
        'options[document][require_matching_selfie]': 'true',
      }),
    });
    return readProviderResponse(response, stripeSession);
  }
}
