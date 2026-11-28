import { Inject, Logger, type OnModuleInit } from '@nestjs/common';
import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { db } from '@vehicles-marketplace/db';
import type { StorageService } from '@vehicles-marketplace/storage';
import { DRAFT_RETENTION_MS } from '@vehicles-marketplace/validation';
import { STORAGE_SERVICE } from '../../common/storage/storage.tokens';

export const ADVERT_DRAFT_QUEUE = 'advert-drafts';

export function archiveInactiveDrafts(now: Date) {
  const cutoff = new Date(now.getTime() - DRAFT_RETENTION_MS);
  return db.listing.updateMany({
    where: {
      status: 'DRAFT',
      OR: [
        { draftActivityAt: { lte: cutoff } },
        { draftActivityAt: null, updatedAt: { lte: cutoff } },
      ],
    },
    data: { status: 'ARCHIVED', archivedAt: now },
  });
}

@Processor(ADVERT_DRAFT_QUEUE)
export class AdvertDraftProcessor extends WorkerHost implements OnModuleInit {
  private readonly logger = new Logger(AdvertDraftProcessor.name);

  constructor(
    @InjectQueue(ADVERT_DRAFT_QUEUE) private readonly queue: Queue,
    @Inject(STORAGE_SERVICE) private readonly storage: StorageService,
  ) {
    super();
  }

  async onModuleInit() {
    await this.queue.upsertJobScheduler(
      'advert-draft-maintenance',
      { every: 15 * 60_000 },
      {
        name: 'maintain',
        data: {},
        opts: { removeOnComplete: 10, removeOnFail: 20 },
      },
    );
  }

  async process() {
    await archiveInactiveDrafts(new Date());
    let cursor: string | undefined;
    for (;;) {
      const rows = await db.discardedDraftMedia.findMany({
        orderBy: { listingId: 'asc' },
        take: 100,
        where: cursor ? { listingId: { gt: cursor } } : undefined,
      });
      for (const { listingId, paths } of rows) {
        try {
          await Promise.all(paths.map((path) => this.storage.delete(path)));
          await db.discardedDraftMedia.deleteMany({ where: { listingId } });
        } catch (error) {
          this.logger.warn(
            `Unable to clean up media for discarded draft ${listingId}: ${String(error)}`,
          );
        }
      }
      if (rows.length < 100) return;
      cursor = rows[rows.length - 1]!.listingId;
    }
  }
}
