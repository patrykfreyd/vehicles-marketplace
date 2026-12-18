import { Inject, Logger, type OnModuleInit } from '@nestjs/common';
import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { db, lockFraudChecks, recordPhotoHash } from '@vehicles-marketplace/db';
import type { StorageService } from '@vehicles-marketplace/storage';
import { STORAGE_SERVICE } from '../../common/storage/storage.tokens';
import { perceptualPhotoHash } from './photo-hash';

export const PHOTO_HASH_BACKFILL_QUEUE = 'photo-hash-backfill';

@Processor(PHOTO_HASH_BACKFILL_QUEUE)
export class PhotoHashBackfillProcessor extends WorkerHost implements OnModuleInit {
  private readonly logger = new Logger(PhotoHashBackfillProcessor.name);

  constructor(
    @InjectQueue(PHOTO_HASH_BACKFILL_QUEUE) private readonly queue: Queue,
    @Inject(STORAGE_SERVICE) private readonly storage: StorageService,
  ) {
    super();
  }

  async onModuleInit() {
    await this.queue.upsertJobScheduler(
      'photo-hash-backfill',
      { every: 60 * 60_000 },
      { name: 'backfill', data: {}, opts: { removeOnComplete: 1, removeOnFail: 5 } },
    );
  }

  async process() {
    let cursor: string | undefined;
    for (;;) {
      const rows = await db.media.findMany({
        where: { status: 'DONE', photoHash: null, id: cursor ? { gt: cursor } : undefined },
        orderBy: { id: 'asc' },
        take: 100,
        select: { id: true, originalPath: true },
      });
      for (const row of rows) {
        try {
          const hash = await perceptualPhotoHash(await this.storage.download(row.originalPath));
          await db.$transaction(
            async (tx) => {
              await lockFraudChecks(tx);
              await recordPhotoHash(tx, row.id, hash);
            },
            { timeout: 15_000 },
          );
        } catch {
          this.logger.warn(`Unable to hash existing photo ${row.id}`);
        }
      }
      if (rows.length < 100) return;
      cursor = rows[rows.length - 1]!.id;
    }
  }
}
