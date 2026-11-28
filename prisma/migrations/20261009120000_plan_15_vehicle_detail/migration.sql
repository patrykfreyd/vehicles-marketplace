ALTER TABLE "vehicles" ADD COLUMN "mot_fetched_at" TIMESTAMP(3);
CREATE TABLE "listing_ai_summaries" (
  "id" TEXT NOT NULL PRIMARY KEY, "listing_id" TEXT NOT NULL UNIQUE,
  "summary" TEXT NOT NULL, "input_hash" TEXT NOT NULL,
  "generated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "listing_ai_summaries_listing_id_fkey" FOREIGN KEY ("listing_id") REFERENCES "listings"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE TABLE "vehicle_mot_history" (
  "id" TEXT NOT NULL PRIMARY KEY, "vehicle_id" TEXT NOT NULL, "test_id" TEXT NOT NULL,
  "test_date" TIMESTAMP(3) NOT NULL, "result" TEXT NOT NULL,
  "odometer_value" INTEGER, "odometer_unit" TEXT,
  "advisories" TEXT[] DEFAULT ARRAY[]::TEXT[], "defects" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "fetched_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "vehicle_mot_history_vehicle_id_fkey" FOREIGN KEY ("vehicle_id") REFERENCES "vehicles"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "vehicle_mot_history_vehicle_id_test_id_key" ON "vehicle_mot_history"("vehicle_id", "test_id");
CREATE INDEX "vehicle_mot_history_vehicle_id_idx" ON "vehicle_mot_history"("vehicle_id");
