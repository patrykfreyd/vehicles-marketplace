import { afterEach, expect, it, vi } from 'vitest';
import { getDealerPricingDecode, getDealerPricingProvenance, StripeIdentity } from './providers';

afterEach(() => vi.unstubAllGlobals());

it('keeps missing provenance fields unknown and returns the sandbox indicator', async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValue(
    Response.json({
      success: true,
      data: {
        provenance: {
          vrm: 'RO21PAD',
          finance: {
            has_outstanding_finance: true,
            finance_details: [{ agreement_number: 'private' }],
          },
          stolen: { is_stolen: null },
          write_off: {
            is_write_off: true,
            category: 'S',
            write_off_records: [
              {
                category: 'S',
                loss_date: '2024-06-01',
                status: 'Structural damage',
                claim_number: 'private',
              },
            ],
          },
        },
      },
      meta: { is_sandbox: true },
    }),
  );
  vi.stubGlobal('fetch', request);
  const result = await getDealerPricingProvenance('fixture', { vrm: 'RO21PAD' });
  expect(result).toEqual({
    registration: 'RO21PAD',
    vin: null,
    checkedAt: null,
    outstandingFinance: true,
    stolen: null,
    policeMarkedStolen: null,
    insurerTheftRecorded: null,
    writtenOff: true,
    writeOffCategory: 'S',
    writeOffRecords: [{ category: 'S', lossDate: '2024-06-01', status: 'Structural damage' }],
    sandbox: true,
  });
  expect(request).toHaveBeenCalledWith(
    'https://www.dealerpricing.co.uk/api/v1/vehicle/provenance',
    expect.objectContaining({ method: 'POST', body: '{"vrm":"RO21PAD"}' }),
  );
});

it('creates a hosted Stripe document and selfie session with an idempotency key', async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValue(
    Response.json({
      id: 'vs_fixture',
      client_reference_id: 'seller',
      status: 'requires_input',
      livemode: false,
      url: 'https://verify.stripe.com/start/fixture',
      client_secret: 'private',
    }),
  );
  vi.stubGlobal('fetch', request);
  const result = await new StripeIdentity('fixture').create('seller', null);
  expect(result).toMatchObject({ id: 'vs_fixture', status: 'requires_input', livemode: false });
  expect(result).not.toHaveProperty('client_secret');
  const options = request.mock.calls[0]?.[1];
  expect(options?.headers).toMatchObject({ 'Idempotency-Key': 'seller-identity-seller-first' });
  expect((options?.body as URLSearchParams).get('options[document][require_matching_selfie]')).toBe(
    'true',
  );
});

it('decodes a VIN and returns available V5C issue dates', async () => {
  const vin = 'LSJWP4396SZ244868';
  const request = vi.fn<typeof fetch>().mockResolvedValue(
    Response.json({
      success: true,
      data: {
        vehicle: {
          vrm: 'RO21PAD',
          vin,
          make: 'MG',
          model: 'MG3',
          year: 2021,
          v5c_issue_dates: ['2021-05-01'],
        },
      },
      meta: { is_sandbox: true },
    }),
  );
  vi.stubGlobal('fetch', request);
  expect(await getDealerPricingDecode('fixture', { vin })).toMatchObject({
    registration: 'RO21PAD',
    vin,
    v5cIssueDates: ['2021-05-01'],
    sandbox: true,
  });
  expect(request).toHaveBeenCalledWith(
    'https://www.dealerpricing.co.uk/api/v1/vehicle/decode',
    expect.objectContaining({ method: 'POST', body: JSON.stringify({ vin }) }),
  );
});
