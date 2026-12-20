import { listingSellerRecipients } from '../dealers/dealer-access';
import { Injectable } from '@nestjs/common';
import { DAY_MS, db, type Prisma } from '@vehicles-marketplace/db';
import { SearchRequestSchema } from '@vehicles-marketplace/validation';
import { PricingService } from '../pricing/pricing.service';
import { SearchService } from '../search/search.service';
import { competitorPriceDrops } from '../seller-performance/market-movements';
import { SellerCoachService } from '../seller-performance/seller-coach.service';
import { NotificationsService } from './notifications.service';

const active = { status: { in: ['LIVE', 'RESERVED'] } } satisfies Prisma.ListingWhereInput;
const sevenDays = 7 * DAY_MS;

@Injectable()
export class NotificationAlertsService {
  constructor(
    private readonly notifications: NotificationsService,
    private readonly search: SearchService,
    private readonly pricing: PricingService,
    private readonly coach: SellerCoachService,
  ) {}

  async savedSearchMatches() {
    let after: string | undefined;
    for (;;) {
      const searches = await db.savedSearch.findMany({
        where: { notificationsEnabled: true, id: { gt: after } },
        orderBy: { id: 'asc' },
        take: 100,
      });
      if (!searches.length) return;
      for (const saved of searches) {
        const filters = SearchRequestSchema.safeParse(saved.filters);
        if (!filters.success) continue;
        for (;;) {
          const matches = await this.search.unseenSavedSearchMatches(
            filters.data,
            saved.id,
            saved.userId,
          );
          if (!matches.length) break;
          const shouldContinue = await db.$transaction(async (tx) => {
            // Serialize with deleting or pausing the search and with other runs.
            const [enabled] = await tx.$queryRaw<{ id: string }[]>`
              SELECT id FROM saved_searches WHERE id = ${saved.id} AND notifications_enabled FOR UPDATE
            `;
            if (!enabled) return false;
            let notified = false;
            for (const match of matches) {
              const [listing] = await tx.$queryRaw<{ id: string }[]>`
                SELECT id FROM listings WHERE id = ${match.id}
                  AND status IN ('LIVE', 'RESERVED') FOR SHARE
              `;
              if (!listing) continue;
              const marker = await tx.savedSearchMatch.createMany({
                data: { savedSearchId: saved.id, listingId: match.id },
                skipDuplicates: true,
              });
              if (!marker.count) continue;
              const added = await this.notifications.notify(
                saved.userId,
                'NEW_MATCH',
                'New saved search match',
                `${match.title || 'A car'} matches your saved search “${saved.name}”.`,
                { listingId: match.id, savedSearchId: saved.id },
                { tx, eventKey: `match:${saved.id}:${match.id}` },
              );
              notified ||= added;
            }
            if (notified)
              await tx.savedSearch.update({
                where: { id: saved.id },
                data: { lastNotifiedAt: new Date() },
              });
            return true;
          });
          if (!shouldContinue || matches.length < 100) break;
        }
      }
      after = searches.at(-1)!.id;
    }
  }

  async nightly(today: Date) {
    const day = new Date(today.getTime() - DAY_MS);
    await this.interestAlerts(day);
    await this.sellerAlerts(today);
  }

  private async interestAlerts(day: Date) {
    const start = new Date(day.getTime() - sevenDays);
    const runs = await db.$queryRaw<{ id: string; views: number; average: number }[]>`
      SELECT current.listing_id AS id, current.views,
        (COALESCE(SUM(previous.views), 0)::float / 7) AS average
      FROM listing_metrics_daily current
      JOIN listings ON listings.id = current.listing_id
      LEFT JOIN listing_metrics_daily previous ON previous.listing_id = current.listing_id
        AND previous.date >= ${start}::date AND previous.date < current.date
      WHERE current.date = ${day}::date AND current.views >= 10
        AND listings.status IN ('LIVE', 'RESERVED') AND listings.published_at <= ${start}
      GROUP BY current.listing_id, current.views
      HAVING current.views >= 3 * COALESCE(SUM(previous.views), 0)::float / 7
    `;
    for (const { id, views, average } of runs) {
      const listing = await db.listing.findFirst({
        where: { id, ...active },
        select: { sellerId: true, title: true, watchlists: { select: { userId: true } } },
      });
      if (!listing) continue;
      const name = listing.title || 'Your advert';
      const eventKey = `interest:${day.toISOString()}:${id}`;
      const sellerIds = await listingSellerRecipients(id, listing.sellerId);
      await db.$transaction((tx) =>
        this.notifications.notifyRecipients(
          tx,
          sellerIds,
          'TRAFFIC_SPIKE',
          'Advert traffic spike',
          `${name} received ${views} views in a day, compared with a daily average of ${average.toFixed(1)} over the previous seven days.`,
          { listingId: id, listingTitle: name, sellerAdvert: true },
          eventKey,
        ),
      );

      await db.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`high-interest:${id}`}, 0))`;
        const recent = await tx.notification.findMany({
          where: {
            type: 'HIGH_INTEREST',
            listingId: id,
            createdAt: { gt: new Date(Date.now() - sevenDays) },
          },
          select: { userId: true },
        });
        const suppressed = new Set([...sellerIds, ...recent.map(({ userId }) => userId)]);
        const recipients = listing.watchlists
          .map(({ userId }) => userId)
          .filter((userId) => !suppressed.has(userId));
        await this.notifications.notifyRecipients(
          tx,
          recipients,
          'HIGH_INTEREST',
          'High interest in a watched car',
          `${listing.title || 'A car on your watchlist'} is getting more views than usual.`,
          { listingId: id },
          eventKey,
        );
      });
    }
  }

  private async sellerAlerts(today: Date) {
    const previous = await db.marketSnapshotRun.findFirst({
      where: { date: { lt: today } },
      orderBy: { date: 'desc' },
    });
    const drops = previous ? await competitorPriceDrops(previous.date, today) : new Set<string>();
    const competitors = new Map(
      (
        await db.listing.findMany({
          where: { id: { in: [...drops] }, ...active },
          select: { id: true, sellerId: true, dealerId: true },
        })
      ).map(({ id, sellerId, dealerId }) => [id, dealerId || sellerId]),
    );
    let after: string | undefined;
    for (;;) {
      const listings = await db.listing.findMany({
        where: { ...active, id: { gt: after } },
        orderBy: { id: 'asc' },
        take: 100,
        select: {
          id: true,
          sellerId: true,
          dealerId: true,
          title: true,
          publishedAt: true,
          vehicle: {
            select: { id: true, derivativeId: true, mileageMiles: true, firstRegisteredAt: true },
          },
        },
      });
      if (!listings.length) return;
      for (const listing of listings) {
        const { id, sellerId: originalSellerId, title, publishedAt, vehicle } = listing;
        const members = await listingSellerRecipients(id, originalSellerId);
        const sellerId = members.includes(originalSellerId) ? originalSellerId : members[0];
        if (!sellerId) continue;
        const name = title || 'your advert';
        const payload = { listingId: id, listingTitle: name, sellerAdvert: true };
        if (competitors.size) {
          const { comparables } = await this.pricing.comparablesFor(vehicle);
          const count = comparables.filter(({ listingId, status }) => {
            const owner = competitors.get(listingId);
            return status !== 'SOLD' && owner && owner !== (listing.dealerId || originalSellerId);
          }).length;
          if (count)
            await this.notifications.notify(
              sellerId,
              'COMPETITOR_PRICE_DROP',
              'Competitor price drops',
              `${count} ${count === 1 ? 'advert comparable to' : 'adverts comparable to'} ${name} reduced ${count === 1 ? 'its' : 'their'} asking price.`,
              { ...payload, count },
              { eventKey: `competitor:${today.toISOString()}:${id}` },
            );
        }
        if (!publishedAt || publishedAt.getTime() > today.getTime() - sevenDays) continue;
        const lastEnquiry = await db.listingMetricsDaily.findFirst({
          where: { listingId: id, messages: { gt: 0 } },
          orderBy: { date: 'desc' },
          select: { date: true },
        });
        if (lastEnquiry && today.getTime() - lastEnquiry.date.getTime() <= sevenDays) continue;
        const eventKey = `coach:${id}:${(lastEnquiry?.date ?? publishedAt).toISOString()}`;
        const type = 'NO_ENQUIRY_REMINDER';
        const preference = await this.notifications.preference(sellerId, type);
        if (!preference.inAppEnabled && !preference.emailEnabled && !preference.pushEnabled)
          continue;
        const existing = await db.notification.findUnique({
          where: { userId_type_eventKey: { userId: sellerId, type, eventKey } },
          select: { id: true },
        });
        if (existing) continue;
        const coach = await this.coach.coach(sellerId, id);
        const body = [coach.diagnosis, ...coach.recommendations.map(({ text }) => text)].join('\n');
        await this.notifications.notify(
          sellerId,
          type,
          'No enquiries in seven days',
          body,
          payload,
          { eventKey },
        );
      }
      after = listings.at(-1)!.id;
    }
  }
}
