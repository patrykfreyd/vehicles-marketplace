-- Persist seller progress and activity independently of listing publication.
ALTER TABLE "listings"
    ADD COLUMN "wizard_step" TEXT,
    ADD COLUMN "wizard_mileage_set" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "wizard_created" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "draft_activity_at" TIMESTAMP(3);

CREATE INDEX "listings_status_draft_activity_at_idx" ON "listings"("status", "draft_activity_at");

ALTER TABLE "vehicles"
    ADD COLUMN "condition_notes" TEXT,
    ADD COLUMN "additional_notes" TEXT;

ALTER TABLE "listing_price_history" DROP CONSTRAINT "listing_price_history_listing_id_fkey";
ALTER TABLE "listing_price_history" ADD CONSTRAINT "listing_price_history_listing_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "listings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "media" DROP CONSTRAINT "media_listing_id_fkey";
ALTER TABLE "media" ADD CONSTRAINT "media_listing_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "listings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "vehicle_equipment" DROP CONSTRAINT "vehicle_equipment_vehicle_id_fkey";
ALTER TABLE "vehicle_equipment" ADD CONSTRAINT "vehicle_equipment_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "vehicle_modifications" DROP CONSTRAINT "vehicle_modifications_vehicle_id_fkey";
ALTER TABLE "vehicle_modifications" ADD CONSTRAINT "vehicle_modifications_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "discarded_draft_media" (
    "listing_id" TEXT NOT NULL,
    "paths" TEXT[],
    CONSTRAINT "discarded_draft_media_pkey" PRIMARY KEY ("listing_id")
);
