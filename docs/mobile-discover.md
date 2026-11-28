# Mobile Discover

Open **Discover cars** on the mobile home screen. Browse anonymously; Like and
Watch prompt for login. Unverified accounts can save subject to the existing
account-wide seven-day verification deadline. Nearby asks for foreground location
only when the user presses **Use my location**. Permission denial and location
failure leave the other tabs available.

Following displays a coming-later message. Finance estimates display a future-update
message on each card. Neither placeholder performs calculations or creates follow
relationships. For You uses recency and derivative diversity; learned ranking remains
Plan 29. Saved screens remain Plan 17, backed by the new `likes` and `watchlists` tables.

## API and pagination

- `GET /api/v1/discover/feed`: public, four supported tabs, optional paired origin
  coordinates, opaque cursor, 20 results per page. `items` use `SearchResultSchema`;
  `cards[listingId]` contains processed gallery metadata, seller type, and the same
  provisional price-assessment heuristic used by Vehicle Detail.
- `POST /api/v1/discover/saved-state`: authenticated read of the caller's state for
  up to 20 listing IDs. No user ID accepted from the client.
- `POST` / `DELETE /api/v1/listings/:id/like` and `/watch`: authenticated,
  idempotent ensure/remove operations. Removing a save is allowed after a listing
  becomes hidden. Adding requires LIVE/RESERVED and an approved derivative.

Custom feeds snapshot up to 500 candidate IDs. Cursors expire after 30 minutes and
are bound to the tab/location. Refresh starts a new snapshot. For You spreads
derivatives across page boundaries, retaining recency where feasible. If mixed
inventory runs out of alternate derivatives, surplus cars are left out of that
For You snapshot rather than showing consecutive identical derivatives. They remain
available in Latest/search. A single-derivative inventory can show consecutive cars.
Latest/Nearby delegate to search with NEWEST/DISTANCE_ASC and
inherit search's live offset pagination semantics (inventory changes can move results;
the client deduplicates overlapping pages).

Price Drops compares every recorded price with its predecessor, including history
before the 14-day window, and selects each listing's largest recent decrease. Ties
sort by decrease time then listing ID. Old-only decreases and initial prices do not
qualify. Public visibility is checked again when hydrating every page.

## Memory, images and gestures

The app uses the FlashList 2 version bundled with Expo 57. Version 2 no longer uses
`estimatedItemSize`; rows have an explicit measured viewport height and a one-screen
draw distance. It snaps one card at a time using native paging physics. Like feedback
and pinch transforms use Reanimated. Horizontal pan fails when the finger moves
vertically, allowing vertical feed scrolling. Pinching temporarily disables feed
scrolling. The shared PhotoViewer is also used by Vehicle Detail.

At most 60 card records stay in client state. Old pages are evicted while preserving
the visible car. Only current +/-1 viewers mount; moving further away resets their
photo positions. Those three cards alone prefetch medium/thumbnail photos, with
disk caching and no original/large-image fallback. The native decoded-image cache
still requires measurement on hardware; a bounded JS array alone is not proof of
bounded total process memory.

`subscribeDiscover` in the mobile discover library exposes session-start,
impression, and skipped-car signals without a retained queue. Plan 27 owns the
future ingestion subscriber.

## Device verification (still required)

1. Start local Postgres/Redis and run `pnpm db:migrate:dev` (or deploy checked-in
   migrations to an appropriate local database).
2. Import at least two approved catalogue derivatives and process exterior and
   interior photos through the existing upload pipeline. Run `pnpm db:seed:discover`
   to create 240 repeatable fixture listings with their own copies of those real
   processed photos (set `UPLOAD_ROOT` to the local API's photo directory).
   This command refuses production environments and does not overwrite existing cars.
3. On a mid-range physical Android device, use a release build with a reachable API
   and photo origin. Swipe 30 cards, exercise horizontal swipes, Exterior/Interior
   position memory, pinch and rapid diagonal swipes. Record device/OS, frame timings,
   and any visible image pop-in under warm and cold cache/network conditions.
4. Record process/native/JS memory at 0, 50, 100 and 200 swipes, then scroll backward
   through retained cards. Confirm memory settles and eviction does not jump cars.
5. Like/watch, revisit the feed, restart the app and confirm state. Try offline
   mutations and confirm rollback. Once Plan 17 exists, also check its Saved screens.

Automated coverage includes database-backed feed/save tests, ranking across page
boundaries, request validation, 240-card data retention, prefetch windows, and shared
viewer category/gesture tests. Physical-device smoothness, decoded-image memory,
and the future Saved-screen integration cannot be signed off by these tests.

## Implementation verification

`pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test --concurrency=2`, and
Prisma schema validation passed. Lint retains existing warnings in the component
demos. The fixture seed also passed a standalone TypeScript check.
The production Android export passed and produced a Hermes bundle in
`.data/discover-android-export`. Mobile lint, type checking, and all five mobile
tests passed again after the toolchain fixes below.

The mobile toolchain uses Babel 7 because Expo's worklet transforms reject Babel 8.
Metro resolves polyfills through `@react-native/js-polyfills`, since the existing
React Native 0.87 dependency removed the entry still referenced by Expo 57.
The existing React Native version is outside Reanimated 4.5's declared 0.83–0.86
peer range; JavaScript bundling alone cannot verify native compatibility. Check
this when building and profiling on the physical Android device.

Database-backed tests were skipped: the local Docker engine could not start.
The checked-in Like/Watchlist migration has therefore not been applied in this
session. Run the database integration suite against local Postgres/Redis after
applying it. Physical Android frame/memory checks and the Plan 17 Saved-screen
check remain outstanding.
