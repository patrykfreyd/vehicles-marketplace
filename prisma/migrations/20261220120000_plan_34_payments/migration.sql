CREATE TYPE "PackageType" AS ENUM ('FEATURED_LISTING', 'BOOST', 'PREMIUM', 'VEHICLE_HISTORY_CHECK');
CREATE TYPE "PurchaseStatus" AS ENUM ('PENDING', 'COMPLETED', 'REFUNDED', 'FAILED');

ALTER TABLE "listings" ADD COLUMN "featured_until" TIMESTAMP(3), ADD COLUMN "boosted_until" TIMESTAMP(3), ADD COLUMN "premium_until" TIMESTAMP(3);

CREATE TABLE "promotion_packages" (
    "id" TEXT PRIMARY KEY,
    "type" "PackageType" NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "price_pence" INTEGER NOT NULL,
    "duration_days" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE "purchases" (
    "id" TEXT PRIMARY KEY,
    "user_id" TEXT NOT NULL,
    "dealer_id" TEXT,
    "listing_id" TEXT REFERENCES "listings"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    "package_id" TEXT NOT NULL REFERENCES "promotion_packages"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "package_name" TEXT NOT NULL,
    "package_type" "PackageType" NOT NULL,
    "duration_days" INTEGER,
    "amount_pence" INTEGER NOT NULL,
    "stripe_checkout_id" TEXT UNIQUE,
    "stripe_payment_intent_id" TEXT UNIQUE,
    "stripe_invoice_url" TEXT,
    "status" "PurchaseStatus" NOT NULL DEFAULT 'PENDING',
    "effect_until" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "purchases_listing_id_status_idx" ON "purchases"("listing_id", "status");
CREATE INDEX "purchases_user_id_created_at_idx" ON "purchases"("user_id", "created_at");
CREATE INDEX "purchases_dealer_id_created_at_idx" ON "purchases"("dealer_id", "created_at");

CREATE TABLE "stripe_events" (
    "id" TEXT PRIMARY KEY,
    "processed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "dealer_plans" (
    "id" TEXT PRIMARY KEY,
    "name" TEXT NOT NULL,
    "price_pence" INTEGER NOT NULL,
    "listing_limit" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true
);

CREATE TABLE "dealer_subscriptions" (
    "id" TEXT PRIMARY KEY,
    "dealer_id" TEXT NOT NULL UNIQUE REFERENCES "dealers"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "stripe_subscription_id" TEXT UNIQUE,
    "stripe_customer_id" TEXT,
    "stripe_checkout_id" TEXT UNIQUE,
    "plan_id" TEXT NOT NULL REFERENCES "dealer_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "status" TEXT NOT NULL,
    "current_period_end" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO "promotion_packages" ("id", "type", "name", "description", "price_pence", "duration_days") VALUES
    ('featured-30', 'FEATURED_LISTING', 'Featured', 'Featured search placement for 30 days.', 999, 30),
    ('premium', 'PREMIUM', 'Premium', 'Priority search placement until sold, with availability confirmation every 30 days.', 1999, 30),
    ('boost-1', 'BOOST', '24-hour boost', 'Additional search visibility for 24 hours.', 199, 1),
    ('boost-3', 'BOOST', '3-day boost', 'Additional search visibility for 3 days.', 399, 3),
    ('boost-7', 'BOOST', '7-day boost', 'Additional search visibility for 7 days.', 699, 7);

INSERT INTO "dealer_plans" ("id", "name", "price_pence", "listing_limit") VALUES
    ('starter', 'Starter', 4900, 10),
    ('pro', 'Pro', 14900, 50),
    ('unlimited', 'Unlimited', 29900, NULL);
