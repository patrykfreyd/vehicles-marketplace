-- CreateEnum
CREATE TYPE "DealerStaffRole" AS ENUM ('OWNER', 'MANAGER', 'STAFF');

-- AlterEnum
ALTER TYPE "ReportEntityType" ADD VALUE 'REVIEW';

-- AlterEnum
ALTER TYPE "ModerationActionType" ADD VALUE 'HIDE_REVIEW';

-- AlterTable
ALTER TABLE "listings" ADD COLUMN     "dealer_id" TEXT;

-- CreateTable
CREATE TABLE "dealers" (
    "id" TEXT NOT NULL,
    "business_name" TEXT NOT NULL,
    "description" TEXT,
    "logo_url" TEXT,
    "companies_house_number" TEXT,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dealers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dealer_staff" (
    "id" TEXT NOT NULL,
    "dealer_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "role" "DealerStaffRole" NOT NULL,
    "joined_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dealer_staff_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dealer_invitations" (
    "id" TEXT NOT NULL,
    "dealer_id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" "DealerStaffRole" NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dealer_invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reviews" (
    "id" TEXT NOT NULL,
    "dealer_id" TEXT NOT NULL,
    "reviewer_id" TEXT NOT NULL,
    "rating" INTEGER NOT NULL,
    "title" TEXT,
    "comment" TEXT,
    "reply" TEXT,
    "replied_at" TIMESTAMP(3),
    "hidden_at" TIMESTAMP(3),
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "review_helpful_votes" (
    "review_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,

    CONSTRAINT "review_helpful_votes_pkey" PRIMARY KEY ("review_id","user_id")
);

-- CreateTable
CREATE TABLE "dealer_bulk_uploads" (
    "id" TEXT NOT NULL,
    "dealer_id" TEXT NOT NULL,
    "requested_by_id" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "total_rows" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dealer_bulk_uploads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dealer_bulk_upload_rows" (
    "upload_id" TEXT NOT NULL,
    "row_number" INTEGER NOT NULL,
    "registration" TEXT NOT NULL,
    "listing_id" TEXT,
    "errors" TEXT[],
    "warnings" TEXT[],

    CONSTRAINT "dealer_bulk_upload_rows_pkey" PRIMARY KEY ("upload_id","row_number")
);

-- CreateIndex
CREATE UNIQUE INDEX "dealers_companies_house_number_key" ON "dealers"("companies_house_number");

-- CreateIndex
CREATE INDEX "dealer_staff_user_id_idx" ON "dealer_staff"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "dealer_staff_dealer_id_user_id_key" ON "dealer_staff"("dealer_id", "user_id");

-- CreateIndex
CREATE INDEX "dealer_invitations_email_idx" ON "dealer_invitations"("email");

-- CreateIndex
CREATE UNIQUE INDEX "dealer_invitations_dealer_id_email_key" ON "dealer_invitations"("dealer_id", "email");

-- CreateIndex
CREATE INDEX "reviews_dealer_id_hidden_at_deleted_at_created_at_idx" ON "reviews"("dealer_id", "hidden_at", "deleted_at", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "reviews_dealer_id_reviewer_id_key" ON "reviews"("dealer_id", "reviewer_id");

-- CreateIndex
CREATE INDEX "dealer_bulk_uploads_dealer_id_created_at_idx" ON "dealer_bulk_uploads"("dealer_id", "created_at");

-- CreateIndex
CREATE INDEX "listings_dealer_id_status_idx" ON "listings"("dealer_id", "status");

-- AddForeignKey
ALTER TABLE "dealer_staff" ADD CONSTRAINT "dealer_staff_dealer_id_fkey" FOREIGN KEY ("dealer_id") REFERENCES "dealers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dealer_staff" ADD CONSTRAINT "dealer_staff_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dealer_invitations" ADD CONSTRAINT "dealer_invitations_dealer_id_fkey" FOREIGN KEY ("dealer_id") REFERENCES "dealers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_dealer_id_fkey" FOREIGN KEY ("dealer_id") REFERENCES "dealers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_helpful_votes" ADD CONSTRAINT "review_helpful_votes_review_id_fkey" FOREIGN KEY ("review_id") REFERENCES "reviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_helpful_votes" ADD CONSTRAINT "review_helpful_votes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dealer_bulk_uploads" ADD CONSTRAINT "dealer_bulk_uploads_dealer_id_fkey" FOREIGN KEY ("dealer_id") REFERENCES "dealers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dealer_bulk_upload_rows" ADD CONSTRAINT "dealer_bulk_upload_rows_upload_id_fkey" FOREIGN KEY ("upload_id") REFERENCES "dealer_bulk_uploads"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "listings" ADD CONSTRAINT "listings_dealer_id_fkey" FOREIGN KEY ("dealer_id") REFERENCES "dealers"("id") ON DELETE SET NULL ON UPDATE CASCADE;


ALTER TABLE "reviews" ADD CONSTRAINT "reviews_rating_check" CHECK ("rating" BETWEEN 1 AND 5);
