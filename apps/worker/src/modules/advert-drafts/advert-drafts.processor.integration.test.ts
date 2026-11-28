import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { Queue } from 'bullmq';
import { db } from '@vehicles-marketplace/db';
import type { StorageService } from '@vehicles-marketplace/storage';
import { DRAFT_RETENTION_MS } from '@vehicles-marketplace/validation';
import { AdvertDraftProcessor } from './advert-drafts.processor';

describe.skipIf(process.env.WORKER_TEST_HAS_REAL_INFRA !== 'true')(
  'advert draft maintenance',
  () => {
    const ownerId = `draft-retention-${randomUUID()}`;
    const ids = ['expired', 'recent', 'live', 'legacy', 'discarded'].map(
      (name) => `${ownerId}-${name}`,
    );

    beforeAll(async () => {
      await db.user.create({
        data: { id: ownerId, email: `${ownerId}@example.com`, displayName: 'Draft retention' },
      });
    });

    afterAll(async () => {
      await db.discardedDraftMedia.deleteMany({ where: { listingId: { in: ids } } });
      await db.listing.deleteMany({ where: { sellerId: ownerId } });
      await db.vehicle.deleteMany({ where: { ownerId } });
      await db.user.deleteMany({ where: { id: ownerId } });
    });

    it('archives inactive drafts and removes queued photos while preserving active and recently edited adverts', async () => {
      const now = Date.now();
      const old = new Date(now - DRAFT_RETENTION_MS - 60_000);
      const recent = new Date(now - DRAFT_RETENTION_MS + 60_000);
      const [expired, edited, live, legacy, discarded] = ids as [
        string,
        string,
        string,
        string,
        string,
      ];
      for (const [id, status, draftActivityAt] of [
        [expired, 'DRAFT', old],
        [edited, 'DRAFT', recent],
        [live, 'LIVE', old],
        [legacy, 'DRAFT', null],
      ] as const) {
        await db.listing.create({
          data: {
            id,
            status,
            draftActivityAt,
            updatedAt: old,
            seller: { connect: { id: ownerId } },
            pricePence: 0,
            vehicle: {
              create: { id: `${id}-vehicle`, ownerId, registration: 'AA00AAA', mileageMiles: 0 },
            },
          },
        });
      }
      await db.discardedDraftMedia.create({
        data: { listingId: discarded, paths: ['listings/draft/original/photo.jpg'] },
      });
      const remove = vi.fn<StorageService['delete']>().mockResolvedValue(undefined);
      const worker = new AdvertDraftProcessor(
        {} as Queue,
        { delete: remove } as unknown as StorageService,
      );
      await worker.process();

      const rows = await db.listing.findMany({ where: { sellerId: ownerId } });
      expect(Object.fromEntries(rows.map(({ id, status }) => [id, status]))).toEqual({
        [expired]: 'ARCHIVED',
        [edited]: 'DRAFT',
        [live]: 'LIVE',
        [legacy]: 'ARCHIVED',
      });
      expect(rows.find(({ id }) => id === expired)?.archivedAt).toBeInstanceOf(Date);
      expect(remove).toHaveBeenCalledWith('listings/draft/original/photo.jpg');
      expect(
        await db.discardedDraftMedia.findUnique({ where: { listingId: discarded } }),
      ).toBeNull();
    });
  },
);
