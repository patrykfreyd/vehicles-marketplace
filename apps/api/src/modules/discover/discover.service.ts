import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { canAccessDealerListing, listingSellerRecipients } from '../dealers/dealer-access';
import { db, Prisma } from '@vehicles-marketplace/db';
import { createId } from '@vehicles-marketplace/utils';
import {
  SearchRequestSchema,
  type DiscoverRequest,
  type DiscoverResponse,
  type DiscoverCard,
  type RecommendationContext,
  type SavedState,
} from '@vehicles-marketplace/validation';
import type { StorageService } from '@vehicles-marketplace/storage';
import type Redis from 'ioredis';
import { REDIS } from '../../common/redis/redis.module';
import { STORAGE_SERVICE } from '../../common/storage/storage.tokens';
import { SearchService } from '../search/search.service';
import { PricingService } from '../pricing/pricing.service';
import { NotificationsService } from '../notifications/notifications.service';
import { discoverVisibility as visible, PersonalizationService } from './personalization.service';

const PAGE_SIZE = 20;
const CANDIDATE_LIMIT = 500;
interface Cursor {
  query: string;
  page: number;
  ids?: string[];
  userId?: string;
  batchId?: string;
  algorithmVersion?: string;
}

function recommendationContexts(
  items: { listingId: string }[],
  ids: string[],
  batchId: string,
  algorithmVersion: string,
  surface: RecommendationContext['surface'],
  offset = 0,
) {
  return Object.fromEntries(
    items.map(({ listingId }) => {
      const position = offset + ids.indexOf(listingId) + 1;
      return [
        listingId,
        { recommendationId: `${batchId}_${position}`, algorithmVersion, surface, position },
      ];
    }),
  );
}

@Injectable()
export class DiscoverService {
  constructor(
    private readonly search: SearchService,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(STORAGE_SERVICE) private readonly storage: StorageService,
    private readonly pricing: PricingService,
    private readonly personalization: PersonalizationService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  async feed(input: DiscoverRequest, userId?: string): Promise<DiscoverResponse> {
    const query = JSON.stringify([input.tab, input.originLatitude, input.originLongitude]);
    let cursor: Cursor = { query, page: 1, userId };
    if (input.cursor) {
      const stored = await this.redis.get(`DISCOVER:${input.cursor}`);
      if (!stored) throw new BadRequestException('This feed expired. Refresh to see more cars.');
      cursor = JSON.parse(stored) as Cursor;
      if (cursor.query !== query)
        throw new BadRequestException('Refresh after changing feed or location.');
      if (cursor.userId !== userId)
        throw new BadRequestException('Refresh after changing accounts.');
    } else if (input.tab === 'FOR_YOU') {
      cursor = {
        ...cursor,
        ...(await this.personalization.rank(userId, input)),
        userId,
        batchId: createId('rec'),
      };
    } else if (input.tab === 'PRICE_DROPS') {
      // LAG must see the complete history, including the price before the 14-day window.
      // Rank each listing once by its largest recent decrease, then the decrease's recency.
      const rows = await db.$queryRaw<{ id: string }[]>(Prisma.sql`
        WITH changes AS (
          SELECT listing_id, changed_at, price_pence,
            LAG(price_pence) OVER (PARTITION BY listing_id ORDER BY changed_at, id) AS previous
          FROM listing_price_history
        ), drops AS (
          SELECT DISTINCT ON (listing_id) listing_id, previous - price_pence AS drop_pence, changed_at
          FROM changes WHERE previous > price_pence AND changed_at >= NOW() - INTERVAL '14 days'
          ORDER BY listing_id, drop_pence DESC, changed_at DESC
        )
        SELECT l.id FROM drops d JOIN listings l ON l.id = d.listing_id
        JOIN vehicles v ON v.id = l.vehicle_id JOIN derivatives der ON der.id = v.derivative_id
        WHERE l.status IN ('LIVE', 'RESERVED') AND der.status = 'APPROVED'
        ${userId ? Prisma.sql`AND NOT EXISTS (SELECT 1 FROM blocked_users b WHERE b.blocker_id = ${userId} AND b.blocked_user_id = l.seller_id)` : Prisma.empty}
        ORDER BY d.drop_pence DESC, d.changed_at DESC, l.id ASC LIMIT ${CANDIDATE_LIMIT}
      `);
      cursor.ids = rows.map((r) => r.id);
    }
    const ids = cursor.ids?.slice((cursor.page - 1) * PAGE_SIZE, cursor.page * PAGE_SIZE);
    const response = await this.results(input, cursor.page, ids, userId);
    const total = cursor.ids?.length ?? response.total;
    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    let nextCursor: string | null = null;
    if (cursor.page < totalPages) {
      nextCursor = createId('dsc');
      await this.redis.set(
        `DISCOVER:${nextCursor}`,
        JSON.stringify({ ...cursor, page: cursor.page + 1 }),
        'EX',
        1800,
      );
    }
    const cards = await this.cards(response.items.map((i) => i.listingId));
    const items = response.items.filter((i) => cards[i.listingId]);
    return {
      items,
      page: cursor.page,
      pageSize: PAGE_SIZE,
      total,
      totalPages,
      nextCursor,
      cards,
      ...(ids && cursor.batchId && cursor.algorithmVersion
        ? {
            recommendations: recommendationContexts(
              items,
              ids,
              cursor.batchId,
              cursor.algorithmVersion,
              'discover_for_you',
              (cursor.page - 1) * PAGE_SIZE,
            ),
          }
        : {}),
    };
  }

  async homeRecommendations(userId?: string) {
    const { ids, algorithmVersion } = await this.personalization.rank(userId);
    const page = ids.slice(0, PAGE_SIZE);
    const { items } = await this.results({ tab: 'FOR_YOU' }, 1, page, userId);
    return {
      items,
      recommendations: recommendationContexts(
        items,
        page,
        createId('rec'),
        algorithmVersion,
        'web_home',
      ),
    };
  }

  private async results(input: DiscoverRequest, page: number, ids?: string[], userId?: string) {
    const response = await this.search.search(
      SearchRequestSchema.parse({
        sort: input.tab === 'NEARBY' ? 'DISTANCE_ASC' : 'NEWEST',
        originLatitude: input.originLatitude,
        originLongitude: input.originLongitude,
        page: ids ? 1 : page,
        pageSize: PAGE_SIZE,
      }),
      undefined,
      ids,
      userId,
    );
    if (ids) response.items.sort((a, b) => ids.indexOf(a.listingId) - ids.indexOf(b.listingId));
    return response;
  }

  private async cards(ids: string[]): Promise<Record<string, DiscoverCard>> {
    const rows = await db.listing.findMany({
      where: { ...visible, id: { in: ids } },
      include: {
        vehicle: true,
        seller: { select: { sellerProfile: { select: { type: true } } } },
        media: {
          where: {
            status: 'DONE',
            OR: [{ mediumPath: { not: null } }, { thumbnailPath: { not: null } }],
          },
          orderBy: { position: 'asc' },
        },
      },
    });
    return Object.fromEntries(
      await Promise.all(
        rows.map(async (row) => {
          const { assessment } = await this.pricing.assess(row.vehicle, row.pricePence);
          return [
            row.id,
            {
              sellerType: row.seller.sellerProfile?.type ?? 'PRIVATE',
              priceAssessment: assessment,
              media: row.media.map((m) => ({
                ...m,
                originalUrl: this.storage.getUrl(m.originalPath),
                largeUrl: m.largePath ? this.storage.getUrl(m.largePath) : null,
                mediumUrl: m.mediumPath ? this.storage.getUrl(m.mediumPath) : null,
                thumbnailUrl: m.thumbnailPath ? this.storage.getUrl(m.thumbnailPath) : null,
                createdAt: m.createdAt.toISOString(),
                updatedAt: m.updatedAt.toISOString(),
              })),
            } satisfies DiscoverCard,
          ] as const;
        }),
      ),
    );
  }

  async savedStates(userId: string, listingIds: string[]) {
    const [likes, watches] = await Promise.all([
      db.like.findMany({
        where: { userId, listingId: { in: listingIds } },
        select: { listingId: true },
      }),
      db.watchlist.findMany({
        where: { userId, listingId: { in: listingIds } },
        select: { listingId: true },
      }),
    ]);
    return {
      states: Object.fromEntries(
        listingIds.map((id) => [
          id,
          {
            liked: likes.some((l) => l.listingId === id),
            watched: watches.some((w) => w.listingId === id),
          },
        ]),
      ),
    };
  }

  async save(
    userId: string,
    listingId: string,
    kind: 'like' | 'watch',
    enabled: boolean,
  ): Promise<SavedState> {
    // Removing an old save remains possible after a listing leaves the public feed.
    const where = { userId, listingId };
    const data = { id: createId(kind === 'like' ? 'lik' : 'wat'), ...where };
    const listing =
      enabled &&
      (await db.listing.findFirst({
        where: { ...visible, id: listingId },
        select: { id: true, sellerId: true, dealerId: true, title: true },
      }));
    if (enabled && !listing) throw new NotFoundException('Listing not found');
    // PostgreSQL resolves duplicate saves atomically using the unique constraint.
    if (kind === 'like') {
      if (enabled) await db.like.createMany({ data, skipDuplicates: true });
      else await db.like.deleteMany({ where });
    } else {
      if (listing && this.notifications && !(await canAccessDealerListing(listing, userId))) {
        const notifications = this.notifications;
        await db.$transaction(async (tx) => {
          const result = await tx.watchlist.createMany({ data, skipDuplicates: true });
          if (!result.count) return;
          const name = listing.title || 'your advert';
          const recipients = listing.dealerId
            ? await listingSellerRecipients(listingId, listing.sellerId, tx, userId)
            : [listing.sellerId];
          for (const recipient of recipients)
            await notifications.notify(
              recipient,
              'NEW_WATCHLIST_DIGEST',
              'New watchlist adds',
              `A buyer added ${name} to their watchlist.`,
              { listingId, listingTitle: name, sellerAdvert: true },
              { tx, eventKey: data.id },
            );
        });
      } else if (enabled) await db.watchlist.createMany({ data, skipDuplicates: true });
      else await db.watchlist.deleteMany({ where });
    }
    return (await this.savedStates(userId, [listingId])).states[listingId]!;
  }
}
