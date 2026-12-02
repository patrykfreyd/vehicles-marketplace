ALTER TABLE "listings" ADD COLUMN "view_count" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "listing_metrics_daily" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "listing_id" TEXT NOT NULL REFERENCES "listings"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "date" DATE NOT NULL,
    "search_impressions" INTEGER NOT NULL DEFAULT 0,
    "feed_impressions" INTEGER NOT NULL DEFAULT 0,
    "views" INTEGER NOT NULL DEFAULT 0,
    "likes" INTEGER NOT NULL DEFAULT 0,
    "watchlists" INTEGER NOT NULL DEFAULT 0,
    "messages" INTEGER NOT NULL DEFAULT 0,
    "viewing_requests" INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX "listing_metrics_daily_listing_id_date_key" ON "listing_metrics_daily"("listing_id", "date");

CREATE TABLE "listing_metrics_hourly" (
    "listing_id" TEXT NOT NULL REFERENCES "listings"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "hour" TIMESTAMP(3) NOT NULL,
    "search_impressions" INTEGER NOT NULL DEFAULT 0,
    "feed_impressions" INTEGER NOT NULL DEFAULT 0,
    "views" INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY ("listing_id", "hour")
);
CREATE INDEX "listing_metrics_hourly_hour_idx" ON "listing_metrics_hourly"("hour");

CREATE TABLE "market_snapshots_daily" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "derivative_id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "live_listing_count" INTEGER NOT NULL,
    "median_price_pence" INTEGER NOT NULL,
    "listings" JSONB NOT NULL
);
CREATE UNIQUE INDEX "market_snapshots_daily_derivative_id_date_key" ON "market_snapshots_daily"("derivative_id", "date");
CREATE INDEX "market_snapshots_daily_date_idx" ON "market_snapshots_daily"("date");

CREATE TABLE "market_snapshot_runs" ("date" DATE NOT NULL PRIMARY KEY);
