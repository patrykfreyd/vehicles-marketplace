CREATE TABLE "likes" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "user_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "listing_id" TEXT NOT NULL REFERENCES "listings"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "likes_user_id_listing_id_key" ON "likes"("user_id", "listing_id");
CREATE INDEX "likes_listing_id_idx" ON "likes"("listing_id");
CREATE TABLE "watchlists" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "user_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "listing_id" TEXT NOT NULL REFERENCES "listings"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "watchlists_user_id_listing_id_key" ON "watchlists"("user_id", "listing_id");
CREATE INDEX "watchlists_listing_id_idx" ON "watchlists"("listing_id");
