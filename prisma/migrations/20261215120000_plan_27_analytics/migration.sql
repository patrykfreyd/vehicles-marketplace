-- CreateTable
CREATE TABLE "analytics_events" (
    "id" TEXT NOT NULL,
    "event_name" TEXT NOT NULL,
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "anonymous_id" TEXT,
    "session_id" TEXT NOT NULL,
    "user_id" TEXT,
    "listing_id" TEXT,
    "vehicle_id" TEXT,
    "derivative_id" TEXT,
    "generation_id" TEXT,
    "model_id" TEXT,
    "make_id" TEXT,
    "search_id" TEXT,
    "recommendation_id" TEXT,
    "source" TEXT,
    "medium" TEXT,
    "campaign" TEXT,
    "platform" TEXT,
    "device_type" TEXT,
    "properties" JSONB,

    CONSTRAINT "analytics_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "anonymous_identity_links" (
    "id" TEXT NOT NULL,
    "anonymous_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "linked_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "anonymous_identity_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_acquisitions" (
    "id" TEXT NOT NULL,
    "user_id" TEXT,
    "anonymous_id" TEXT,
    "first_touch_source" TEXT,
    "first_touch_medium" TEXT,
    "first_touch_campaign" TEXT,
    "first_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_acquisitions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "analytics_events_event_name_occurred_at_idx" ON "analytics_events"("event_name", "occurred_at");

-- CreateIndex
CREATE INDEX "analytics_events_occurred_at_idx" ON "analytics_events"("occurred_at");

-- CreateIndex
CREATE INDEX "analytics_events_user_id_idx" ON "analytics_events"("user_id");

-- CreateIndex
CREATE INDEX "analytics_events_anonymous_id_idx" ON "analytics_events"("anonymous_id");

-- CreateIndex
CREATE INDEX "analytics_events_session_id_idx" ON "analytics_events"("session_id");

-- CreateIndex
CREATE INDEX "analytics_events_listing_id_idx" ON "analytics_events"("listing_id");

-- CreateIndex
CREATE INDEX "analytics_events_vehicle_id_idx" ON "analytics_events"("vehicle_id");

-- CreateIndex
CREATE INDEX "analytics_events_derivative_id_idx" ON "analytics_events"("derivative_id");

-- CreateIndex
CREATE INDEX "analytics_events_generation_id_idx" ON "analytics_events"("generation_id");

-- CreateIndex
CREATE INDEX "analytics_events_model_id_idx" ON "analytics_events"("model_id");

-- CreateIndex
CREATE INDEX "analytics_events_make_id_idx" ON "analytics_events"("make_id");

-- CreateIndex
CREATE INDEX "analytics_events_search_id_idx" ON "analytics_events"("search_id");

-- CreateIndex
CREATE INDEX "analytics_events_recommendation_id_idx" ON "analytics_events"("recommendation_id");

-- CreateIndex
CREATE INDEX "anonymous_identity_links_user_id_idx" ON "anonymous_identity_links"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "anonymous_identity_links_anonymous_id_user_id_key" ON "anonymous_identity_links"("anonymous_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_acquisitions_user_id_key" ON "user_acquisitions"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "user_acquisitions_anonymous_id_key" ON "user_acquisitions"("anonymous_id");

