import { BadRequestException, ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { Prisma, type PrismaClient } from '@prisma/client';
import type { AnalyticsEventInput } from '@vehicles-marketplace/analytics-types';
import { createId } from '@vehicles-marketplace/utils';
import {
  normalizeAnalyticsSearch,
  RecommendationContextSchema,
} from '@vehicles-marketplace/validation';
import { DB } from '../../common/db/db.module';

function acquisition(event: Prisma.AnalyticsEventCreateManyInput) {
  return {
    id: createId('acq'),
    firstSeenAt: event.occurredAt,
    firstTouchSource: event.source,
    firstTouchMedium: event.medium,
    firstTouchCampaign: event.campaign,
  };
}

@Injectable()
export class AnalyticsService {
  constructor(@Inject(DB) private readonly db: PrismaClient) {}

  async ingest(events: AnalyticsEventInput[], sessionUserId?: string) {
    const latest = Date.now() + 5 * 60_000;
    const rows = events
      .map(({ actor, occurredAt, marketingConsent, attribution, properties, ...event }) => {
        if (actor && actor !== sessionUserId)
          throw new ForbiddenException('Analytics session changed');
        const time = new Date(occurredAt);
        if (time.getTime() > latest)
          throw new BadRequestException('Analytics timestamp is in the future');
        const userId = actor === null ? undefined : sessionUserId;
        if (!userId && ['REGISTER', 'LOGIN'].includes(event.eventName))
          throw new ForbiddenException('Authentication required for account events');
        const touch = marketingConsent ? attribution : undefined;
        const detail = properties as Prisma.InputJsonObject | undefined;
        const safeProperties: Record<string, Prisma.InputJsonValue | null> = {
          ...detail,
          marketingConsent: marketingConsent === true,
        };
        delete safeProperties.referrer;
        if (event.eventName.startsWith('RECOMMENDATION_')) {
          const context = RecommendationContextSchema.safeParse({
            ...safeProperties,
            recommendationId: event.recommendationId,
          });
          if (!event.listingId || !context.success)
            throw new BadRequestException(
              'Recommendation events require listing and placement context',
            );
        }
        if (event.eventName === 'SEARCH_PERFORMED' || event.eventName === 'SEARCH_ZERO_RESULTS') {
          const criteria = normalizeAnalyticsSearch(safeProperties.criteria);
          if (criteria) safeProperties.criteria = criteria;
          else delete safeProperties.criteria;
        }
        return {
          ...event,
          occurredAt: time,
          userId,
          source: touch?.source,
          medium: touch?.medium,
          campaign: touch?.campaign,
          properties: touch?.referrer
            ? { ...safeProperties, referrer: touch.referrer }
            : safeProperties,
        };
      })
      .sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime());

    for (let attempt = 1; ; attempt++) {
      try {
        await this.db.$transaction(
          async (tx) => {
            const inserted = await tx.analyticsEvent.createManyAndReturn({
              data: rows,
              skipDuplicates: true,
              select: { id: true },
            });
            const accepted = new Set(inserted.map(({ id }) => id));
            const anonymous = new Map<string, (typeof rows)[number]>();
            const registered = new Map<string, (typeof rows)[number]>();
            for (const row of rows) {
              if (!accepted.delete(row.id)) continue;
              if (row.anonymousId && !anonymous.has(row.anonymousId))
                anonymous.set(row.anonymousId, row);
              if (row.userId && !registered.has(row.userId)) registered.set(row.userId, row);
            }

            if (anonymous.size) {
              await tx.userAcquisition.createMany({
                data: [...anonymous].map(([anonymousId, row]) => ({
                  ...acquisition(row),
                  anonymousId,
                })),
                skipDuplicates: true,
              });
            }

            for (const [userId, row] of registered) {
              if (row.anonymousId) {
                await tx.anonymousIdentityLink.createMany({
                  data: [{ id: createId('ail'), anonymousId: row.anonymousId, userId }],
                  skipDuplicates: true,
                });
              }
              if (await tx.userAcquisition.findUnique({ where: { userId }, select: { id: true } }))
                continue;
              const promoted = row.anonymousId
                ? await tx.userAcquisition.updateMany({
                    where: { anonymousId: row.anonymousId, userId: null },
                    data: { userId },
                  })
                : undefined;
              if (!promoted?.count)
                await tx.userAcquisition.create({ data: { ...acquisition(row), userId } });
            }
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        );
        return;
      } catch (error) {
        if (
          attempt >= 4 ||
          !(error instanceof Prisma.PrismaClientKnownRequestError) ||
          !['P2034', 'P2002'].includes(error.code)
        )
          throw error;
      }
    }
  }
}
