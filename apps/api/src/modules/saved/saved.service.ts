import { canAccessDealerListing } from '../dealers/dealer-access';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { dailyMetricsId, db, Prisma, utcDay, utcHour } from '@vehicles-marketplace/db';
import { createId } from '@vehicles-marketplace/utils';
import {
  SearchRequestSchema,
  type Collection,
  type CreateSavedSearch,
  type SavedListQuery,
  type SearchResult,
  type UpdateSavedSearch,
} from '@vehicles-marketplace/validation';
import { SearchService } from '../search/search.service';

export const SAVED_LIMITS = {
  collections: 20,
  collectionItems: 200,
  savedSearches: 50,
} as const;

@Injectable()
export class SavedService {
  constructor(private readonly search: SearchService) {}

  async likes(userId: string, query: SavedListQuery) {
    const [rows, total] = await Promise.all([
      db.like.findMany({
        where: { userId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: { listingId: true },
      }),
      db.like.count({ where: { userId } }),
    ]);
    return this.savedPage(
      rows.map((row) => row.listingId),
      query,
      total,
    );
  }

  async watchlist(userId: string, query: SavedListQuery) {
    const [rows, total] = await Promise.all([
      db.watchlist.findMany({
        where: { userId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: { listingId: true },
      }),
      db.watchlist.count({ where: { userId } }),
    ]);
    return this.savedPage(
      rows.map((row) => row.listingId),
      query,
      total,
    );
  }

  async recentlyViewed(userId: string) {
    const rows = await db.recentlyViewed.findMany({
      where: { userId },
      orderBy: [{ viewedAt: 'desc' }, { id: 'desc' }],
      take: 50,
      select: { listingId: true },
    });
    return { items: await this.summaries(rows.map((row) => row.listingId)) };
  }

  async recordView(userId: string | undefined, listingId: string) {
    const viewedAt = new Date();
    const day = utcDay(viewedAt.getTime());
    const date = new Date(day);
    const hour = new Date(utcHour(viewedAt.getTime()));
    await db.$transaction(async (tx) => {
      const listing = await tx.listing.findUnique({
        where: { id: listingId },
        select: { sellerId: true, dealerId: true, status: true },
      });
      const owns = !!listing && !!userId && (await canAccessDealerListing(listing, userId, tx));
      if (!listing || (!['LIVE', 'RESERVED'].includes(listing.status) && !owns))
        throw new NotFoundException('Listing not found');

      // Record views without touching Listing.updatedAt, which guards seller edits and detail caching.
      if (!owns) {
        const counted = await tx.$executeRaw`
          UPDATE listings SET view_count = view_count + 1
          WHERE id = ${listingId} AND status IN ('LIVE', 'RESERVED')
        `;
        if (!counted) throw new NotFoundException('Listing not found');
        await tx.listingMetricsDaily.upsert({
          where: { listingId_date: { listingId, date } },
          create: { id: dailyMetricsId(listingId, day), listingId, date, views: 1 },
          update: { views: { increment: 1 } },
        });
        await tx.listingMetricsHourly.upsert({
          where: { listingId_hour: { listingId, hour } },
          create: { listingId, hour, views: 1 },
          update: { views: { increment: 1 } },
        });
      }
      if (userId)
        await tx.recentlyViewed.upsert({
          where: { userId_listingId: { userId, listingId } },
          create: { id: createId('rvw'), userId, listingId, viewedAt },
          update: { viewedAt },
        });
    });
    return { listingId, viewedAt: viewedAt.toISOString() };
  }

  async collections(userId: string) {
    const rows = await db.collection.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: {
        items: {
          orderBy: [{ addedAt: 'desc' }, { id: 'desc' }],
          select: { listingId: true },
        },
      },
    });
    return {
      items: await Promise.all(
        rows.map(async (row): Promise<Collection> => ({
          id: row.id,
          name: row.name,
          createdAt: row.createdAt.toISOString(),
          itemCount: row.items.length,
          items: await this.summaries(row.items.map((item) => item.listingId)),
        })),
      ),
    };
  }

  async createCollection(userId: string, name: string): Promise<Collection> {
    if ((await db.collection.count({ where: { userId } })) >= SAVED_LIMITS.collections)
      throw new BadRequestException(
        `You can create up to ${SAVED_LIMITS.collections} collections.`,
      );
    const row = await db.collection.create({
      data: { id: createId('col'), userId, name },
    });
    return {
      id: row.id,
      name: row.name,
      createdAt: row.createdAt.toISOString(),
      itemCount: 0,
      items: [],
    };
  }

  async renameCollection(userId: string, collectionId: string, name: string) {
    await this.ownedCollection(userId, collectionId);
    const row = await db.collection.update({ where: { id: collectionId }, data: { name } });
    const listed = await this.collections(userId);
    return listed.items.find((item) => item.id === row.id)!;
  }

  async deleteCollection(userId: string, collectionId: string) {
    await this.ownedCollection(userId, collectionId);
    await db.collection.delete({ where: { id: collectionId } });
    return { deleted: true as const };
  }

  async addCollectionItem(userId: string, collectionId: string, listingId: string) {
    await this.ownedCollection(userId, collectionId);
    const existing = await db.collectionItem.findUnique({
      where: { collectionId_listingId: { collectionId, listingId } },
      select: { id: true },
    });
    if (existing) return { collectionId, listingId, added: true };
    const [itemCount, listing] = await Promise.all([
      db.collectionItem.count({ where: { collectionId } }),
      db.listing.findUnique({ where: { id: listingId }, select: { id: true } }),
    ]);
    if (!listing) throw new NotFoundException('Listing not found');
    if (itemCount >= SAVED_LIMITS.collectionItems)
      throw new BadRequestException(
        `A collection can contain up to ${SAVED_LIMITS.collectionItems} cars.`,
      );
    try {
      await db.collectionItem.create({
        data: { id: createId('cli'), collectionId, listingId },
      });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002')
        throw error;
    }
    return { collectionId, listingId, added: true };
  }

  async removeCollectionItem(userId: string, collectionId: string, listingId: string) {
    await this.ownedCollection(userId, collectionId);
    await db.collectionItem.deleteMany({ where: { collectionId, listingId } });
    return { collectionId, listingId, added: false };
  }

  async savedSearches(userId: string) {
    const rows = await db.savedSearch.findMany({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return { items: rows.map((row) => this.savedSearch(row)) };
  }

  async createSavedSearch(userId: string, input: CreateSavedSearch) {
    if ((await db.savedSearch.count({ where: { userId } })) >= SAVED_LIMITS.savedSearches)
      throw new BadRequestException(`You can save up to ${SAVED_LIMITS.savedSearches} searches.`);
    const row = await db.savedSearch.create({
      data: {
        id: createId('ssr'),
        userId,
        name: input.name,
        filters: input.filters as Prisma.InputJsonValue,
        // Explicit as well as a DB default: callers always observe the confirmed decision.
        notificationsEnabled: true,
      },
    });
    return this.savedSearch(row);
  }

  async updateSavedSearch(userId: string, id: string, input: UpdateSavedSearch) {
    await this.ownedSavedSearch(userId, id);
    const row = await db.savedSearch.update({ where: { id }, data: input });
    return this.savedSearch(row);
  }

  async deleteSavedSearch(userId: string, id: string) {
    await this.ownedSavedSearch(userId, id);
    await db.savedSearch.delete({ where: { id } });
    return { deleted: true as const };
  }

  async runSavedSearch(userId: string, id: string) {
    const row = await this.ownedSavedSearch(userId, id);
    return this.search.search(SearchRequestSchema.parse(row.filters), undefined, undefined, userId);
  }

  private async savedPage(ids: string[], query: SavedListQuery, total: number) {
    return {
      items: await this.summaries(ids),
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    };
  }

  private async summaries(ids: string[]): Promise<SearchResult[]> {
    if (!ids.length) return [];
    const results = await Promise.all(
      Array.from({ length: Math.ceil(ids.length / 100) }, (_, index) =>
        ids.slice(index * 100, index * 100 + 100),
      ).map((chunk) =>
        this.search.search(
          SearchRequestSchema.parse({ page: 1, pageSize: chunk.length, sort: 'NEWEST' }),
          undefined,
          chunk,
        ),
      ),
    );
    const byId = new Map(
      results.flatMap((result) => result.items).map((item) => [item.listingId, item]),
    );
    return ids.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
  }

  private async ownedCollection(userId: string, id: string) {
    const row = await db.collection.findFirst({ where: { id, userId }, select: { id: true } });
    if (!row) throw new NotFoundException('Collection not found');
    return row;
  }

  private async ownedSavedSearch(userId: string, id: string) {
    const row = await db.savedSearch.findFirst({ where: { id, userId } });
    if (!row) throw new NotFoundException('Saved search not found');
    return row;
  }

  private savedSearch(row: {
    id: string;
    name: string;
    filters: Prisma.JsonValue;
    notificationsEnabled: boolean;
    lastNotifiedAt: Date | null;
    createdAt: Date;
  }) {
    return {
      id: row.id,
      name: row.name,
      filters: SearchRequestSchema.parse(row.filters),
      notificationsEnabled: row.notificationsEnabled,
      lastNotifiedAt: row.lastNotifiedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
    };
  }
}
