CREATE TYPE "TyreCondition" AS ENUM ('GOOD', 'WORN', 'NEEDS_REPLACEMENT');

ALTER TABLE "vehicles"
    ADD COLUMN "tyre_condition" "TyreCondition",
    ADD COLUMN "keys_count" INTEGER,
    ADD COLUMN "recent_maintenance_notes" TEXT;

ALTER TABLE "listings" ADD COLUMN "last_generated_advert" JSONB;

ALTER TABLE "media" ADD COLUMN "is_cover_photo" BOOLEAN NOT NULL DEFAULT false;

CREATE UNIQUE INDEX "media_one_cover_per_listing" ON "media" ("listing_id") WHERE "is_cover_photo";
