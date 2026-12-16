CREATE TABLE "user_interest_profiles" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "weights" JSONB NOT NULL,
    "algorithm_version" TEXT NOT NULL,
    "computed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_interest_profiles_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "user_interest_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "buyer_intent_scores" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "listing_id" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "computed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "buyer_intent_scores_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "buyer_intent_scores_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "buyer_intent_scores_listing_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "listings"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "user_interest_profiles_user_id_key" ON "user_interest_profiles"("user_id");
CREATE UNIQUE INDEX "buyer_intent_scores_user_id_listing_id_key" ON "buyer_intent_scores"("user_id", "listing_id");
CREATE INDEX "buyer_intent_scores_listing_id_idx" ON "buyer_intent_scores"("listing_id");
CREATE INDEX "analytics_events_user_id_occurred_at_idx" ON "analytics_events"("user_id", "occurred_at");
