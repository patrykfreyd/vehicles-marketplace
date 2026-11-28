-- CreateEnum
CREATE TYPE "CatalogueEquipmentFitment" AS ENUM ('STANDARD', 'OPTIONAL');

-- CreateTable
CREATE TABLE "articles" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body_markdown" TEXT NOT NULL,
    "related_make_id" TEXT,
    "related_model_id" TEXT,
    "author_user_id" TEXT NOT NULL,
    "published_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "articles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "catalogue_reliability_notes" (
    "id" TEXT NOT NULL,
    "derivative_id" TEXT,
    "make_id" TEXT,
    "engine_slug" TEXT,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "status" "CatalogueStatus" NOT NULL DEFAULT 'AI_DRAFT',
    "source_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "catalogue_reliability_notes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "catalogue_reliability_notes_one_target" CHECK (
        ("derivative_id" IS NOT NULL AND "make_id" IS NULL AND "engine_slug" IS NULL)
        OR ("derivative_id" IS NULL AND "make_id" IS NOT NULL AND "engine_slug" IS NOT NULL)
    )
);

-- CreateTable
CREATE TABLE "derivative_equipment" (
    "derivative_id" TEXT NOT NULL,
    "equipment_id" TEXT NOT NULL,
    "fitment" "CatalogueEquipmentFitment" NOT NULL,

    CONSTRAINT "derivative_equipment_pkey" PRIMARY KEY ("derivative_id","equipment_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "articles_slug_key" ON "articles"("slug");

-- CreateIndex
CREATE INDEX "articles_published_at_idx" ON "articles"("published_at");

-- CreateIndex
CREATE INDEX "catalogue_reliability_notes_derivative_id_status_idx" ON "catalogue_reliability_notes"("derivative_id", "status");

-- CreateIndex
CREATE INDEX "catalogue_reliability_notes_make_id_engine_slug_status_idx" ON "catalogue_reliability_notes"("make_id", "engine_slug", "status");

-- AddForeignKey
ALTER TABLE "articles" ADD CONSTRAINT "articles_related_make_id_fkey" FOREIGN KEY ("related_make_id") REFERENCES "makes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "articles" ADD CONSTRAINT "articles_related_model_id_fkey" FOREIGN KEY ("related_model_id") REFERENCES "models"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "articles" ADD CONSTRAINT "articles_author_user_id_fkey" FOREIGN KEY ("author_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalogue_reliability_notes" ADD CONSTRAINT "catalogue_reliability_notes_derivative_id_fkey" FOREIGN KEY ("derivative_id") REFERENCES "derivatives"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalogue_reliability_notes" ADD CONSTRAINT "catalogue_reliability_notes_make_id_fkey" FOREIGN KEY ("make_id") REFERENCES "makes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "catalogue_reliability_notes" ADD CONSTRAINT "catalogue_reliability_notes_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "catalogue_sources"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "derivative_equipment" ADD CONSTRAINT "derivative_equipment_derivative_id_fkey" FOREIGN KEY ("derivative_id") REFERENCES "derivatives"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "derivative_equipment" ADD CONSTRAINT "derivative_equipment_equipment_id_fkey" FOREIGN KEY ("equipment_id") REFERENCES "equipment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

