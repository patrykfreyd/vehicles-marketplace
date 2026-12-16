-- CreateTable
CREATE TABLE "marketplace_metrics_daily" (
    "id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "dimension" TEXT NOT NULL DEFAULT 'all',
    "value" TEXT NOT NULL DEFAULT '',
    "daily_active_users" INTEGER NOT NULL,
    "weekly_active_users" INTEGER NOT NULL,
    "monthly_active_users" INTEGER NOT NULL,
    "new_visitors" INTEGER NOT NULL,
    "returning_visitors" INTEGER NOT NULL,
    "registrations" INTEGER NOT NULL,
    "searches_performed" INTEGER NOT NULL,
    "search_zero_result_rate" DOUBLE PRECISION NOT NULL,
    "live_listings" INTEGER,
    "new_listings" INTEGER NOT NULL,
    "listings_sold" INTEGER NOT NULL,
    "total_impressions" INTEGER NOT NULL,
    "total_views" INTEGER NOT NULL,
    "total_likes" INTEGER NOT NULL,
    "total_watchlists" INTEGER NOT NULL,
    "total_enquiries" INTEGER NOT NULL,
    "total_viewing_requests" INTEGER NOT NULL,
    "avg_days_to_sale" DOUBLE PRECISION,
    "avg_hours_to_first_enquiry" DOUBLE PRECISION,

    CONSTRAINT "marketplace_metrics_daily_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "search_metrics_daily" (
    "id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "dimension" TEXT NOT NULL DEFAULT 'all',
    "value" TEXT NOT NULL DEFAULT '',
    "search_type" TEXT NOT NULL,
    "search_count" INTEGER NOT NULL,
    "zero_result_count" INTEGER NOT NULL,
    "avg_result_count" DOUBLE PRECISION,
    "result_samples" INTEGER NOT NULL,

    CONSTRAINT "search_metrics_daily_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalogue_metrics_daily" (
    "id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "dimension" TEXT NOT NULL DEFAULT 'all',
    "value" TEXT NOT NULL DEFAULT '',
    "hierarchy_key" TEXT NOT NULL,
    "make_id" TEXT,
    "model_id" TEXT,
    "generation_id" TEXT,
    "page_views" INTEGER NOT NULL,
    "search_appearances" INTEGER NOT NULL,

    CONSTRAINT "catalogue_metrics_daily_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "traffic_metrics_daily" (
    "id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "visitors" INTEGER NOT NULL,
    "new_visitors" INTEGER NOT NULL,
    "returning_visitors" INTEGER NOT NULL,
    "sessions" INTEGER NOT NULL,
    "page_views" INTEGER NOT NULL,

    CONSTRAINT "traffic_metrics_daily_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seller_metrics_daily" (
    "id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "active_sellers" INTEGER NOT NULL,
    "adverts_started" INTEGER NOT NULL,
    "vehicles_confirmed" INTEGER NOT NULL,
    "adverts_abandoned" INTEGER NOT NULL,
    "adverts_published" INTEGER NOT NULL,
    "adverts_sold" INTEGER NOT NULL,

    CONSTRAINT "seller_metrics_daily_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_metrics_daily" (
    "id" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "feature" TEXT NOT NULL,
    "started" INTEGER NOT NULL,
    "completed" INTEGER NOT NULL,
    "failed" INTEGER NOT NULL,
    "accepted" INTEGER NOT NULL,
    "avg_latency_ms" DOUBLE PRECISION,
    "input_tokens" INTEGER NOT NULL,
    "output_tokens" INTEGER NOT NULL,
    "estimated_cost_usd" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "ai_metrics_daily_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "marketplace_metrics_daily_dimension_value_date_key" ON "marketplace_metrics_daily"("dimension", "value", "date");

-- CreateIndex
CREATE UNIQUE INDEX "search_metrics_daily_dimension_value_date_search_type_key" ON "search_metrics_daily"("dimension", "value", "date", "search_type");

-- CreateIndex
CREATE UNIQUE INDEX "catalogue_metrics_daily_hierarchy_key" ON "catalogue_metrics_daily"("dimension", "value", "date", "hierarchy_key");

-- CreateIndex
CREATE UNIQUE INDEX "traffic_metrics_daily_date_key" ON "traffic_metrics_daily"("date");

-- CreateIndex
CREATE UNIQUE INDEX "seller_metrics_daily_date_key" ON "seller_metrics_daily"("date");

-- CreateIndex
CREATE UNIQUE INDEX "ai_metrics_daily_date_feature_key" ON "ai_metrics_daily"("date", "feature");
