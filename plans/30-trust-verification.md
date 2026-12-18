# Plan 30 — Trust & Verification

Status: Implemented
Depends on: Plan 10 (a successful DVLA lookup already implies
registration verification), Plan 15 (`VehicleMotHistory` — reused for the
mileage-consistency check), Plan 11 (`Vehicle`), Plan 13 (adds a
"verified only" filter), Plan 07 (`emailVerified` reused for the seller
badge)
Blocks: nothing structurally downstream; Plan 31 (Fraud) can consume the
signals this plan computes as additional input, without depending on them

## 1. Objective

Implement the "Verified Vehicle" and "Verified Seller" badges from
`idea/vehicle_marketplace_web_mobile_functions.md` §35. The baseline badges
use DVLA lookup, DVSA MOT mileage and confirmed contact details. Twilio
bills the marketplace for SMS verification. DealerPricing and Stripe
Identity are available as opt-in API integrations for the paid tier.

"Done" means: a vehicle whose registration was confirmed via Plan 10's
DVLA lookup and whose declared mileage is consistent with its real MOT
history shows a "Verified Vehicle" badge computed from real, current
data — never a manually-set flag that can silently go stale — and buyers
can filter search to verified vehicles only.

## 2. Decisions carried over from the functions doc

- "✓ Verified Vehicle" checks: registration verified, VIN verified, V5C
  checks where possible, mileage checked, history checked.
- "✓ Verified Seller": identity verification.
- **"Dealer verification should be handled separately"** — the functions
  doc's own explicit line, meaning dealer-specific verification is
  entirely Plan 33's concern, not this plan's.
- Buyers should eventually be able to filter "verified vehicles only."

## 3. New decisions this plan needs to fix

| Decision | Recommendation | Why |
|---|---|---|
| Two-tier vehicle verification | **Tier 1 (V1, free)** uses a successful DVLA Vehicle Enquiry Service lookup and a usable, consistent DVSA MOT reading. **Tier 2** uses DealerPricing for VIN decode, available V5C issue dates, and provenance. | The paid provider is accessible through opt-in admin API routes. Buyer checkout and paid badge rules are future work. |
| Two-tier seller verification | **Tier 1 (V1)** uses verified email and optional Twilio Verify SMS. **Tier 2** uses Stripe Identity document and selfie verification. | Phone verification earns the baseline badge and sellers can list without it. The opt-in identity API starts a Stripe-hosted session and retrieves its status. |
| Badge computation | **Computed at query/render time from real underlying data**, never a manually-set flag — with an optional `manualVerificationOverride` field for genuine edge cases an admin needs to resolve | A hand-toggled "verified" flag can silently go stale (e.g. a later MOT record reveals an inconsistency); computing it from current real data means the badge is always honest, with a human override available only as an explicit exception, not the default mechanism |
| Search-filter performance | Store `Vehicle.mileageConsistencyFlag` and recompute it when MOT history refreshes or declared mileage changes. | The verified-only filter uses an indexed expression over the baseline signals and the override. |

## 4. Data model

```prisma
// extends Plan 07's User
model User {
  // ...existing fields
  phoneNumber   String?  @map("phone_number")
  phoneVerified Boolean  @default(false) @map("phone_verified")
}

// extends Plan 11's Vehicle
model Vehicle {
  // ...existing fields
  registrationVerified      Boolean  @default(false) @map("registration_verified")
  mileageConsistencyFlag    Boolean  @default(false) @map("mileage_consistency_flag") // true = a usable MOT reading and no decrease found
  manualVerificationOverride Boolean? @map("manual_verification_override")
}
```

`registrationVerified` is set `true` automatically the moment a `Vehicle`
is created via a successful Plan 10 DVLA lookup (vs. the manual-entry
fallback, which leaves it `false`) — it doesn't need re-checking later
for vehicles created through a confirmed lookup. The migration recognises
historical VES responses and schedules their MOT data for refresh through
the existing worker. Local fixture lookups never attest registration.

## 5. Mileage-consistency check

```ts
function checkMileageConsistency(vehicle: Vehicle, motHistory: VehicleMotHistory[]): boolean {
  // flags inconsistency if declared current mileage is less than the most
  // recent MOT test's recorded odometer reading, or if odometer readings
  // decrease between successive MOT tests — a real, simple clocking signal
}
```

This function is owned by this plan, but **called from Plan 15's existing
DVSA MOT-history fetch code** (one small addition to an already-built
integration, not a new fetch pipeline) — every time MOT history is
fetched or refreshed, `Vehicle.mileageConsistencyFlag` is recomputed and
stored. The vehicle update service rechecks stored readings after a mileage
edit. An empty history or a history without usable readings leaves the flag
false.

## 6. Phone verification (OTP)

```text
POST /api/v1/users/me/phone/verify-request   { phoneNumber } → sends OTP via SMS
POST /api/v1/users/me/phone/verify-confirm   { code } → sets phoneVerified = true
```

Twilio Verify generates and checks the codes. Configure `TWILIO_ACCOUNT_SID`,
`TWILIO_AUTH_TOKEN` and `TWILIO_VERIFY_SERVICE_SID` using a Verify Service
with SMS and its default ten-minute code lifetime. The API limits sends to
five per hour per account and per normalised number. `GET /api/v1/users/me/phone`
returns the current account's verification status and masked number.
The web and mobile forms are available at `/verify-phone`.

[Twilio Verify setup](https://www.twilio.com/docs/verify)

## 7. Badges & the search filter

```text
VerifiedVehicle = manualVerificationOverride ?? (registrationVerified AND mileageConsistencyFlag)
VerifiedSeller  = emailVerified AND phoneVerified
```

Extends Plan 13's `SearchRequestSchema`:

```ts
verifiedOnly: z.boolean().optional()
```

Filtering applies the same `VerifiedVehicle` expression as a `WHERE`
clause against the stored `registrationVerified`/`mileageConsistencyFlag`
columns — cheap, indexed, no live recomputation per search.

## 8. Out of scope for this plan

- Buyer checkout and publication of paid provenance reports.
- An identity verification UI, an identity badge, and any policy that
  would require a seller to complete document verification.
- Dealer-specific verification → explicitly **Plan 33**, per the
  functions doc's own line
- Report Listing / Report User / Blocked Users — a reactive, different
  kind of trust feature → **Plan 32** (this plan is the proactive/positive
  badge system; Plan 32 is the reactive reporting system)

## 9. Acceptance criteria

- [x] A `Vehicle` created via a successful Plan 10 DVLA lookup has
      `registrationVerified = true`; one created via manual entry has
      `false`.
- [x] A fixture MOT history with a decreasing odometer reading between
      two tests correctly sets `mileageConsistencyFlag = false`.
- [x] `VerifiedVehicle` correctly reflects both underlying flags, and an
      admin-set `manualVerificationOverride` correctly takes precedence
      over the computed result.
- [x] Phone OTP send/verify works end to end against a fixture SMS
      provider response; the 5/hour rate limit is enforced.
- [x] `VerifiedSeller` requires both email and phone verification, not
      either alone.
- [x] `verifiedOnly: true` in a search request returns only listings whose
      vehicle is currently `VerifiedVehicle`, verified against fixture
      data with a mix of verified and unverified vehicles.
- [x] `pnpm lint`/`typecheck`/`build`/`test` pass. The test suite ran
      against isolated PostgreSQL and Redis with Vitest limited to two
      workers.

## 10. Provider selection and activation

1. **Twilio Verify** powers optional phone verification as described in §6.
2. **DealerPricing** lists pay-as-you-go pricing of £2.99 for provenance
   and £0.16 for vehicle decode, with a £10 minimum top-up and free sandbox
   requests for its test registrations. Brego lists £3 for comparable
   pay-as-you-go provenance. DealerPricing covers outstanding finance,
   stolen markers and insurance write-offs in its provenance report.
   Its decode endpoint returns vehicle details and available V5C issue
   dates. [DealerPricing API and pricing](https://www.dealerpricing.co.uk/developer/vehicle-history-check-api)
   [Brego pricing](https://www.brego.io/api-pricing)
3. **Stripe Identity** lists £1.25 per completed document and selfie
   verification in the UK. Stripe hosts capture and this app stores the
   session ID on its owner's account. [Stripe Identity pricing](https://stripe.com/gb/identity)
   [Stripe verification sessions](https://docs.stripe.com/api/identity/verification_sessions/create)

- Set `DEALERPRICING_PROVENANCE_ENABLED=true` and `DEALERPRICING_API_KEY`
  to call `POST /api/v1/admin/vehicle-verification/provenance` or
  `POST /api/v1/admin/vehicle-verification/decode` with either
  `{"registration":"RO21PAD"}` or a `vin`. Both routes require an admin
  session and share a limit of five requests per admin per hour. The
  response identifies sandbox data and preserves unavailable fields as
  `null`. [DealerPricing API reference](https://www.dealerpricing.co.uk/developer/reference)
- Set `STRIPE_IDENTITY_ENABLED=true` and `STRIPE_IDENTITY_SECRET_KEY`
  with access to Identity Verification Sessions. An email-verified user
  can start or resume their own session with
  `POST /api/v1/users/me/identity/session`, open the returned hosted URL,
  and read the current Stripe status with `GET /api/v1/users/me/identity`.
  The response includes Stripe's `liveMode` indicator.
  [Stripe session status and resubmission](https://docs.stripe.com/api/identity/verification_sessions/retrieve)
- An admin can set or clear the baseline vehicle override with
  `PATCH /api/v1/admin/vehicle-verification/:vehicleId/override` using
  `{"override":true}`, `{"override":false}`, or `{"override":null}`.
