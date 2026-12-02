# Plan 24 — Notifications: Alerts, Notification Centre & Push

Status: Implemented
Depends on: Plan 17 (`Watchlist`, `SavedSearch` — this plan is the
consumer those fields were explicitly reserved for), Plan 11 (price-
change/sold transitions this plan hooks into), Plan 22 (comparable-set
logic reused for "new alternative" alerts), Plan 23 (`ListingMetricsDaily`/
`MarketSnapshotDaily` reused for anomaly-based alerts, and the AI Seller
Coach reused for the "no enquiry" reminder's content), Plan 07 (transactional
SMTP email), Plan 04 (the toast/Notification-Centre boundary
this plan implements, already established in Plan 04 §7)
Blocks: nothing structurally downstream; Plan 25 (Messaging) calls into
this plan's shared service for the "new enquiry" alert once it exists

## 1. Objective

Build the persistent, unread-tracked **Notification Centre** plus the
buyer and seller alert triggers from
`idea/vehicle_marketplace_web_mobile_functions.md` §26–27, and Expo push +
email delivery for the alerts that warrant leaving the app. This plan's
central architectural deliverable is a shared `NotificationsService.notify()`
entry point — other modules (Plan 11, Plan 25) call into it rather than
this plan reaching into their tables, keeping trigger logic located next
to the event that causes it.

"Done" means: watching a listing and then seeing its price drop produces a
real notification (in-app, and push if the app is backgrounded), a seller
gets one daily digest rather than fourteen separate pings for fourteen
watchlist adds, and every notification type has a per-user, per-channel
setting the buyer/seller can actually turn off.

## 2. Decisions carried over from the functions doc / Plan 04

- Buyer alerts: New Match, Price Reduction, High Interest, New
  Alternative, Availability (sold).
- Seller alerts: New Watchlist (digest), Traffic Spike, No-Enquiry
  Reminder (with AI-identified improvements), Competitor Price Drop, New
  Enquiry.
- **"Notifications should remain useful rather than becoming spam"** —
  the functions doc's own explicit closing principle for this feature.
- The boundary already fixed in Plan 04 §7: this plan's stored,
  unread-tracked records are the Notification Centre; the toast system
  is separate, for transient in-session feedback only. A realtime event
  (e.g. a message arriving while the app is open) may fire **both** — a
  toast for the instant, and a stored row for the record — but they are
  not the same mechanism.

## 3. New decisions this plan needs to fix

| Decision | Recommendation | Why |
|---|---|---|
| Architecture | A shared **`NotificationsService.notify(userId, type, payload)`** other modules call directly, rather than this plan polling other modules' tables from the outside | Price-drop and sold-status triggers naturally belong next to Plan 11's status-transition code (which already exists); having Plan 11 call `notify()` when it changes state is simpler and more reliable than this plan separately watching for those changes |
| New-match detection | A small `SavedSearchMatch` table (`savedSearchId`, `listingId`, `notifiedAt`) records which listings have already triggered a notification for a given saved search, checked by a periodic (e.g. every few hours) job that re-runs each `SavedSearch` (via Plan 17's existing search-re-run logic) and notifies only on genuinely new matches | Without this dedup table, a saved search would re-notify about the same matching listings on every poll — the table is cheap and makes "new" actually mean new |
| Anomaly-based alerts (High Interest, Traffic Spike) | Reuse **one shared anomaly check** (today's count vs. that listing's own trailing 7-day average, flagged when meaningfully above it) computed during Plan 23's existing nightly aggregation job — used for both the buyer-facing "unusually high interest" alert and the seller-facing "traffic is 3× higher" alert | Same underlying signal, two different audiences — one implementation, not two |
| No-Enquiry Reminder content | Calls the same Seller Coach service as Plan 23's `/coach` endpoint | The reminder includes the coach diagnosis and recommendation text |
| New-Enquiry trigger | Plan 25 (Messaging), built right after this plan, calls `NotificationsService.notify()` when a conversation's first message is sent — **this plan does not depend on Plan 25's tables**, it just defines the notification type and exposes the entry point Plan 25 calls | Keeps the dependency direction correct: the plan that knows *when* an enquiry happens (Messaging) is responsible for saying so, not this plan reaching backward into a not-yet-built module |
| Digest vs. real-time | Watchlist adds, traffic spikes, and competitor price drops use a daily digest by default. Users can opt into instant delivery | Routine activity stays grouped unless a seller asks to receive alerts as they are detected |
| Notification preferences | A dedicated `NotificationPreference` table, one row per `(userId, type)`, not a JSONB blob | Consistent with Plan 03/06's established rule that important, queryable dimensions are real columns, not buried in JSONB |
| Channel matrix | New Enquiry, Price Reduction, and Availability default to push, email, and in-app. Other alerts default to push and in-app | Users can change each channel independently for each alert type |

## 4. Data model

The [Prisma schema](../prisma/schema/notification.prisma) is the source of
truth. In addition to the core records below, it stores each user's
delivery schedule, pending digest events, and retryable push and email
deliveries.

```prisma
enum NotificationType {
  NEW_MATCH PRICE_REDUCTION HIGH_INTEREST NEW_ALTERNATIVE AVAILABILITY_SOLD
  NEW_WATCHLIST_DIGEST TRAFFIC_SPIKE NO_ENQUIRY_REMINDER COMPETITOR_PRICE_DROP NEW_ENQUIRY
}

model Notification {
  id        String           @id
  userId    String           @map("user_id")
  type      NotificationType
  title     String
  body      String
  payload   Json?                              // { listingId, conversationId, ... } for deep-linking
  readAt    DateTime?        @map("read_at")
  createdAt DateTime         @default(now()) @map("created_at")

  @@index([userId, readAt])
  @@map("notifications")
}

model NotificationPreference {
  id           String           @id
  userId       String           @map("user_id")
  type         NotificationType
  inAppEnabled Boolean          @default(true) @map("in_app_enabled")
  pushEnabled  Boolean          @default(true) @map("push_enabled")
  emailEnabled Boolean          @default(true) @map("email_enabled")

  @@unique([userId, type])
  @@map("notification_preferences")
}

model SavedSearchMatch {
  id            String   @id
  savedSearchId String   @map("saved_search_id")
  listingId     String   @map("listing_id")
  notifiedAt    DateTime @default(now()) @map("notified_at")

  @@unique([savedSearchId, listingId])
  @@map("saved_search_matches")
}

model DeviceToken {
  id        String   @id
  userId    String   @map("user_id")
  token     String
  platform  String                      // "ios" | "android"
  createdAt DateTime @default(now()) @map("created_at")

  @@unique([userId, token])
  @@map("device_tokens")
}
```

## 5. `NotificationsService`

```ts
interface NotificationsService {
  notify(
    userId: string,
    type: NotificationType,
    title: string,
    body: string,
    payload?: NotificationPayload,
    options?: { tx?: Prisma.TransactionClient; eventKey?: string },
  ): Promise<boolean>;
}
```

`notify()` uses the user's channel and schedule settings to persist an
inbox item or a pending digest event. Push and SMTP work is recorded within
the same transaction and dispatched asynchronously with retries.

Plan 25 can import `NotificationsModule` and pass the first-message
transaction and a stable event key when invoking `notify()`.

Call sites added to existing plans (small, explicit hooks, not rewrites):

```text
Plan 11's price-change code path      → notify() to every Watchlist holder
Plan 11's SOLD transition             → notify() to every Watchlist holder
Plan 11's publish (LIVE) transition   → checks for cheaper alternatives
                                          against Plan 22's comparable set,
                                          notifies relevant watchers
Plan 25's first-message-sent handler  → notify() to the listing's seller
```

## 6. Scheduled jobs (BullMQ repeatable jobs, reusing the existing worker)

```text
Every few hours:  re-run enabled SavedSearches, dedup via SavedSearchMatch,
                  notify on genuinely new matches
Nightly:          (piggybacks on Plan 23's existing aggregation job)
                  anomaly check → HIGH_INTEREST (buyer) / TRAFFIC_SPIKE (seller)
Daily:            watchlist-add digest per active listing at the user's configured time
                  no-enquiry-reminder check (listings with 0 enquiries in 7+
                  days) → calls Plan 23's /coach endpoint for content
                  competitor-price-drop digest, from MarketSnapshotDaily diffs
```

The existing worker schedules BullMQ jobs and queues the nightly alerts
after metrics roll-up. The API consumes those jobs using its search,
Seller Coach, and email providers.

## 7. Notification Centre UI

A standard list (Plan 04 components), unread count badge, mark-as-read on
open, each row's `payload` driving deep-link navigation to the relevant
listing/conversation. Notification Settings screen: one toggle row per
`NotificationType` × channel, backed directly by `NotificationPreference`.

## 8. Out of scope for this plan

- The messaging system itself → **Plan 25** (this plan only exposes the
  hook Plan 25 calls)
- Viewing-request reminders → **Plan 26**, follows the same call-`notify()`
  pattern once built
- SMS or any channel beyond push/email/in-app
- Sophisticated send-time optimization (e.g. "send at the time this user
  usually opens the app") — sent at a fixed daily/hourly cadence for V1

## 9. Acceptance criteria

- [x] Reducing a fixture listing's price triggers a `PRICE_REDUCTION`
      notification to every user watching it, and only those users.
- [x] Re-running the new-match job twice against an unchanged result set
      produces zero duplicate notifications (verified via
      `SavedSearchMatch`).
- [x] A seller receiving 14 watchlist adds in one day gets exactly one
      digest notification, not 14.
- [x] Disabling push (but not email) for `PRICE_REDUCTION` in
      `NotificationPreference` results in an email being sent but no push
      dispatch, verified against a fixture `DeviceToken`.
- [x] The no-enquiry reminder's body text matches what Plan 23's `/coach`
      endpoint actually returned for that listing — not separately
      generated content.
- [x] Opening an item in the Notification Centre marks it read
      and correctly decrements the unread badge.
- [x] `pnpm lint`/`typecheck`/`build`/`test` remain green.

## 10. Confirmed delivery settings

1. The channel matrix in §3 supplies the defaults. Users can independently
   enable in-app, mobile push, and email for each alert type. Email uses
   the verified account address and the existing SMTP transport.
2. Watchlist adds, traffic spikes, and competitor price drops are delivered
   daily at 17:00 in Europe/London by default. Users can choose another time
   and time zone or receive them as soon as they are detected. Traffic spikes
   and competitor price drops are detected during the nightly aggregation.
3. High Interest alerts have a seven-day cooldown per watcher and listing.
   The shared traffic check requires at least ten daily views and at least
   three times the preceding seven-day average.
