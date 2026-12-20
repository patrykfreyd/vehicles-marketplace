# Plan 34 — Payments & Monetization

Status: Implemented (Stripe account configuration and live checkout verification pending)
Depends on: Plan 11 (`Listing` — packages/boosts attach to it), Plan 20
(re-adds the Package/Promotion/Checkout wizard steps that plan explicitly
skipped for V1), Plan 13 (search ranking gets a small featured/boosted
tiebreak), Plan 33 (dealer billing), Plan 30 (this plan's generic purchase
mechanism is what a future paid vehicle-history-check add-on would plug
into)
Blocks: nothing structurally downstream

## 1. Objective

Build seller-facing monetization: Featured Listings, Premium, Boosts, and
dealer subscription tiers — via **Stripe**, kept fully external
per the low-cost-stack philosophy already applied to email and AI.

**Scope boundary worth stating plainly**: nothing in any idea doc
describes an in-platform buyer-facing checkout for actually purchasing a
vehicle (real cars require legal ownership transfer, financing,
inspection — not a "buy now" button). Every payment flow described
anywhere in the source material is **seller-side**: promotional packages,
boosts, dealer subscriptions. This plan builds only that.

"Done" means: a seller can purchase a Featured Listing package through
Stripe Checkout, the listing correctly gains boosted search ranking for
exactly the purchased duration and no longer, and payment confirmation is
driven by Stripe's webhook (the reliable source of truth), never by a
client-side redirect alone.

## 2. Decisions carried over from the pages doc / functions doc

- Seller wizard/dashboard references: Package/Promotion, Checkout,
  Promote/Boost, Boosts/Promotions, Payments, Invoices (pages doc, both
  web and mobile seller sections).
- Dealer dashboard includes Finance, Featured Listings, Boosts (functions
  doc §34).
- Plan 20 §3 explicitly deferred these wizard steps to this plan; Plan 30
  §3 explicitly deferred a paid vehicle-history-check funded through
  future payment infrastructure — both close here.

## 3. New decisions this plan needs to fix

| Decision | Recommendation | Why |
|---|---|---|
| Payment provider | **Stripe** — Checkout for one-off package purchases, Billing for dealer monthly subscriptions | Hosted checkout and billing keep payment details with the payment provider |
| Payment confirmation source of truth | **Stripe webhook**, never the client-side checkout-success redirect alone | A redirect can be interrupted, manipulated, or simply not fire reliably; the webhook is the only trustworthy signal that money actually moved |
| Invoicing | **Reuse Stripe's built-in invoice/receipt generation** — this plan stores a reference to Stripe's hosted invoice, not a home-built PDF generator | Don't build what a well-integrated provider already gives you, same principle applied to Better Auth (Plan 07) and Resend (Plan 07) rather than self-hosting equivalents |
| VAT/tax handling | **Stripe Tax** enabled in Checkout and Billing | Configure business registrations and appropriate tax treatment in Stripe before live payment collection |
| Unifying mechanism | **One generic `PromotionPackage`/`Purchase` system** covering Featured Listings, Boosts, and (later) a purchasable vehicle-history-check add-on for Plan 30's deferred paid verification tier | Rather than building a separate one-off payment flow every time a new purchasable add-on is invented, this plan's mechanism is generic enough that Plan 30's future paid check just becomes a new `PackageType`, not a new payment integration |
| Exact pricing/duration | Launch prices in §10, based on the refined marketplace pricing model | Fixed GBP prices, independent of vehicle value, with a free advert option and optional paid visibility |

## 4. Data model

The [payments schema](../prisma/schema/payments.prisma) defines the persisted
models and enums.

- `PromotionPackage` stores the active catalogue, including package type,
  name, price in pence, and duration. `VEHICLE_HISTORY_CHECK` is reserved for
  the future paid integration.
- `Purchase` stores the seller, dealer and listing references, the package
  details at purchase time, Stripe Checkout/PaymentIntent IDs, hosted invoice
  URL, purchase status and effective expiry.
- `StripeEvent` tracks processed webhook event IDs.
- `DealerPlan` stores the recurring pricing catalogue and stock allowances.
  `DealerSubscription` records the current Stripe customer, Checkout,
  subscription and price IDs, status and item billing period end.

Extends Plan 11's `Listing`:

```prisma
model Listing {
  // ...existing fields
  featuredUntil DateTime? @map("featured_until")
  boostedUntil  DateTime? @map("boosted_until")
  premiumUntil  DateTime? @map("premium_until")
}
```

## 5. Purchase flow

```text
Seller selects a PromotionPackage (wizard's Package step, or "Promote"
  action on an existing live listing)
        ↓
POST /api/v1/purchases  { packageId, listingId }
        ↓
Server creates a Purchase{status: PENDING}, then a Stripe Checkout Session
        ↓
Seller completes payment on Stripe's hosted page
        ↓
Stripe webhook → POST /api/v1/payments/webhook (signature-verified,
  idempotent by Stripe event ID — Stripe may retry delivery)
        ↓
On payment_intent.succeeded:
  Purchase.status = COMPLETED
  Apply the effect: Listing.featuredUntil / boostedUntil / premiumUntil = now + durationDays
  (or, for a future VEHICLE_HISTORY_CHECK package, triggers Plan 30's
   deferred paid-check flow once that integration exists)
```

Idempotency is enforced by keying processed-event tracking on Stripe's
event ID — a redelivered webhook for an already-processed event is a
no-op, not a double-applied effect.

## 6. Search ranking integration (small addition to Plan 13)

```text
Plan 13's ORDER BY gains a tiebreak:
  premiumUntil > now   → priority placement
  featuredUntil > now  → surfaces higher
  boostedUntil > now   → secondary boost
  (all expire automatically — no cleanup job needed, just a live
   timestamp comparison in the query)
```

No new ranking system — a small, explicit addition to the existing query,
consistent with how every other cross-cutting feature in this project has
extended an existing query rather than building a parallel one.

## 7. Refunds

An admin initiates a refund through `/admin/payments`. When Stripe confirms
that the full payment was refunded, the API sets `Purchase.status = REFUNDED`
and recalculates the listing's visibility from its remaining completed
purchases. An asynchronous refund is reconciled by webhook once it succeeds.

## 8. Out of scope for this plan

- Any in-platform buyer-facing vehicle purchase/checkout → not a feature
  described anywhere in the source material, per §1
- The actual paid vehicle-history-check third-party integration →
  remains Plan 30's scope; this plan only provides the generic purchase
  mechanism it will plug into
- Complex dispute/chargeback handling → basic admin refund only, per §7
- Additional paid intelligence features in the refined pricing proposal beyond
  the existing seller tools and the search-placement benefits implemented here.

## 9. Acceptance criteria

- [x] Purchasing a fixture Featured Listing package correctly creates a
      `PENDING` `Purchase`, and only the webhook confirmation (not the
      client redirect) flips it to `COMPLETED` and sets
      `Listing.featuredUntil`.
- [x] A redelivered webhook for an already-processed Stripe event is
      correctly a no-op, not a double-applied effect.
- [x] A featured listing correctly surfaces higher in Plan 13 search
      results while `featuredUntil` is in the future, and reverts to
      normal ranking automatically once it passes, with no cleanup job
      required.
- [x] An admin-initiated refund correctly reverses both `Purchase.status`
      and the listing's featured/boosted effect.
- [x] `pnpm lint`/`typecheck`/`build`/`test` remain green.

## 10. Confirmed launch decisions

1. Adopt the following prices from `idea/proposed_marketplace_pricing_model_refined.md`.
   The free option uses the existing advert lifecycle. Premium visibility is
   renewed for 30 days whenever the seller confirms that a live advert is still
   available. The one-off promotion catalogue is available to authorised
   private sellers and dealer managers/owners.

   | Product | Price (including applicable tax) | Visibility duration |
   | --- | ---: | --- |
   | Free | £0 | Standard visibility |
   | Featured | £9.99 | 30 days |
   | Premium | £19.99 | Until sold, with confirmation every 30 days |
   | Boost | £1.99 | 24 hours |
   | Boost | £3.99 | 3 days |
   | Boost | £6.99 | 7 days |

2. Include recurring monthly dealer subscriptions in V1, with stock limits
   applied when publishing additional live or reserved adverts. Existing live
   stock stays available when a subscription ends. An active subscription is
   required to publish or resume additional stock.

   | Dealer plan | Monthly price (plus applicable VAT) | Live stock allowance |
   | --- | ---: | --- |
   | Starter | £49 | 10 |
   | Pro | £149 | 50 |
   | Unlimited | £299 | Unlimited |

3. Stripe Tax is enabled in payment and subscription Checkout. Configure the
   account's tax registrations and appropriate product tax codes with the
   business's accounting guidance before enabling live payments.

## 11. Implementation and Stripe setup

- Apply the Prisma migration. It creates the promotion and dealer plan catalogues
  with the launch prices, purchase and subscription records, and webhook event
  tracking. The public `/pricing` page and Checkout both use the server-side
  catalogue.
- The advert wizard offers Package, Promotion, Checkout, and Publish steps.
  The free advert is published first, then the seller is redirected to Stripe
  Checkout for a selected paid package. This starts the visibility period on
  an already-published advert and allows recovery if Checkout is interrupted.
  A boost can also be purchased from the advert dashboard. The wizard offers
  one paid promotion per checkout.
- Web and mobile seller dashboards show purchase status, active visibility
  periods and hosted invoices. Dealer owners can manage their subscription,
  payment methods and recurring invoices through Stripe's customer portal.
- `Purchase` snapshots the purchased package type, name, price and duration.
  Stripe Checkout and PaymentIntent IDs are nullable while Checkout is being
  created. Webhook event IDs are recorded in the same database transaction as
  the purchase effect. Overlapping purchases have independent expiry times,
  and refunds recalculate the remaining effect from other completed purchases.
- Search relevance retains text matching first, with Premium, Featured and
  Boost visibility applied before freshness. Explicit buyer sort orders use
  paid placement only to break ties. All placement expires through timestamp
  comparisons.
- Administrators can refund a completed purchase from `/admin/payments`.

### Stripe account configuration

1. Set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` in the API environment.
   Use test-mode credentials until live account setup is complete.
2. In Stripe, create GBP monthly recurring prices of 4900, 14900 and 29900
   pence for Starter, Pro and Unlimited with exclusive tax behavior. Copy their
   IDs into `STRIPE_DEALER_STARTER_PRICE_ID`, `STRIPE_DEALER_PRO_PRICE_ID` and
   `STRIPE_DEALER_UNLIMITED_PRICE_ID`. Configure the customer portal for
   payment methods, invoices, cancellation, and supported plan changes.
3. Enable Stripe Tax and set the appropriate account tax code and registrations.
4. Register `/api/v1/payments/webhook` as a Stripe webhook endpoint using API
   version `2026-12-16.endive` (the installed Stripe SDK API version). Subscribe
   to `payment_intent.succeeded`, `checkout.session.completed`,
   `checkout.session.expired`, `checkout.session.async_payment_succeeded`,
   `checkout.session.async_payment_failed`, `invoice.paid`, `invoice.payment_failed`,
   `customer.subscription.created`, `customer.subscription.updated`,
   `customer.subscription.deleted`, `charge.refunded`, `refund.created` and `refund.updated`.
5. Complete a test-mode Checkout and refund, then verify the displayed invoice
   and active placement. Check recurring subscription activation, renewal,
   cancellation and the customer portal in Stripe test mode before going live.

### Verification

- Both migrations applied successfully to the local Postgres database, with
  no difference between the database and the Prisma schema.
- 34 database-backed payment, search and advert wizard tests passed, using
  fixture Stripe responses and real signed webhook payloads.
- The running HTTP API passed a smoke test for public package and dealer
  pricing, rejection of an invalid Stripe signature, raw-body signature
  verification and duplicate event delivery.
- Repository lint, typecheck, build and standard test suites passed.
  Lint reported three existing React Hook Form warnings. External Stripe
  account configuration and an actual test-mode Checkout remain pending.
