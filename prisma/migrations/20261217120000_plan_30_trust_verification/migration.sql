ALTER TABLE "users"
  ADD COLUMN "phone_number" TEXT,
  ADD COLUMN "phone_verified" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "pending_phone_number" TEXT,
  ADD COLUMN "pending_phone_verification_sid" TEXT,
  ADD COLUMN "pending_phone_verification_expires_at" TIMESTAMP(3),
  ADD COLUMN "stripe_identity_session_id" TEXT;

ALTER TABLE "vehicle_lookups"
  ADD COLUMN "registration_verified" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "vehicles"
  ADD COLUMN "registration_verified" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "mileage_consistency_flag" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "manual_verification_override" BOOLEAN;

-- Legacy successful VES responses stored the actual JSON, while the local
-- fixture stored the mapped shape with engineCapacityCc.
UPDATE "vehicle_lookups"
SET "registration_verified" = true
WHERE jsonb_typeof("dvla_raw_response") = 'object'
  AND "dvla_raw_response" ? 'make'
  AND "dvla_raw_response" ? 'yearOfManufacture'
  AND NOT ("dvla_raw_response" ? 'engineCapacityCc')
  AND COALESCE("dvla_raw_response" ->> 'registrationNumber', "registration") = "registration";

-- Let the existing DVSA reconciliation rebuild mileage evidence for these vehicles.
UPDATE "vehicles" AS v
SET "registration_verified" = true, "mot_fetched_at" = NULL
FROM "vehicle_lookups" AS l
WHERE v."vehicle_lookup_id" = l."id" AND v."registration" = l."registration"
  AND v."owner_id" = l."requested_by_user_id" AND l."registration_verified";

CREATE INDEX "vehicles_verified_only_idx" ON "vehicles" ("id")
  WHERE COALESCE("manual_verification_override", "registration_verified" AND "mileage_consistency_flag");
