import { BullModule, InjectQueue } from '@nestjs/bullmq';
import { listingSellerRecipients } from '../dealers/dealer-access';
import { Injectable, Logger, Module } from '@nestjs/common';
import { NOTIFICATIONS_QUEUE } from '@vehicles-marketplace/config';
import { db } from '@vehicles-marketplace/db';
import { VIEWING_FOLLOWUP_DELAY_MS } from '@vehicles-marketplace/validation';
import type { Queue } from 'bullmq';
import { NotificationsModule } from './notifications.module';
import { NotificationsService } from './notifications.service';

const hour = 60 * 60_000;
const viewingJobs = [
  { key: '24h', offset: -24 * hour },
  { key: '1h', offset: -hour },
  { key: 'followup', offset: VIEWING_FOLLOWUP_DELAY_MS },
] as const;
export const VIEWING_NOTIFICATION_JOB = 'viewing-notification';
export type ViewingNotificationJob = {
  viewingId: string;
  targetAt: number;
  key: (typeof viewingJobs)[number]['key'];
};

@Injectable()
export class ViewingNotifications {
  private readonly logger = new Logger(ViewingNotifications.name);

  constructor(
    @InjectQueue(NOTIFICATIONS_QUEUE) private readonly queue: Queue,
    private readonly notifications: NotificationsService,
  ) {}

  async schedule(viewingId: string) {
    const viewing = await db.viewingRequest.findUnique({ where: { id: viewingId } });
    if (!viewing?.confirmedAt || viewing.jobsScheduledAt) return;
    const confirmedAt = viewing.confirmedAt.getTime();
    const timestamp = Date.now();
    await this.queue.addBulk(
      viewingJobs.map(({ key, offset }) => {
        const targetAt = confirmedAt + offset;
        return {
          name: VIEWING_NOTIFICATION_JOB,
          data: { viewingId, targetAt, key } satisfies ViewingNotificationJob,
          opts: {
            jobId: `viewing-${viewingId}-${key}`,
            timestamp,
            delay: Math.max(0, targetAt - timestamp),
            attempts: 5,
            backoff: { type: 'exponential', delay: 30_000 },
            removeOnComplete: { age: 7 * 24 * 3600 },
            removeOnFail: { age: 7 * 24 * 3600 },
          },
        };
      }),
    );
    await db.viewingRequest.update({
      where: { id: viewingId },
      data: { jobsScheduledAt: new Date() },
    });
  }

  // Confirmations are durable before Redis is called. The recurring notification
  // job recovers a crash or a Redis outage between commit and enqueue.
  async schedulePending() {
    const rows = await db.viewingRequest.findMany({
      where: { status: 'ACCEPTED', jobsScheduledAt: null },
      orderBy: { confirmedAt: 'asc' },
      select: { id: true },
      take: 50,
    });
    for (const { id } of rows) await this.trySchedule(id);
  }

  async trySchedule(id: string) {
    try {
      await this.schedule(id);
    } catch (error) {
      this.logger.warn(`Unable to schedule notifications for viewing ${id}`, error);
    }
  }

  async deliver({ viewingId, targetAt, key }: ViewingNotificationJob) {
    await db.$transaction(async (tx) => {
      const viewing = await tx.viewingRequest.findUnique({
        where: { id: viewingId },
        include: { conversation: true },
      });
      if (!viewing?.confirmedAt || viewing.status !== 'ACCEPTED' || viewing.outcome) return;
      const { conversationId, conversation } = viewing;
      const payload = { listingId: conversation.listingId, conversationId };
      const options = { tx, eventKey: `viewing-${viewingId}-${key}` };
      if (key === 'followup') {
        await this.notifications.notify(
          conversation.buyerId,
          'VIEWING_FOLLOWUP',
          'Did you view this vehicle?',
          'Tell us what happened at your viewing.',
          { ...payload, viewingRequestId: viewingId },
          options,
        );
        return;
      }

      // A viewing confirmed inside a reminder window already sends a confirmation.
      if (
        targetAt < (viewing.respondedAt?.getTime() ?? 0) ||
        viewing.confirmedAt.getTime() <= Date.now()
      )
        return;
      const when = new Intl.DateTimeFormat('en-GB', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Europe/London',
      }).format(viewing.confirmedAt);
      for (const userId of [
        conversation.buyerId,
        ...(await listingSellerRecipients(
          conversation.listingId,
          conversation.sellerId,
          tx,
          conversation.buyerId,
        )),
      ]) {
        await this.notifications.notify(
          userId,
          'VIEWING_REMINDER',
          'Upcoming vehicle viewing',
          `Your viewing is on ${when} (UK time).`,
          payload,
          options,
        );
      }
    });
  }
}

@Module({
  imports: [BullModule.registerQueue({ name: NOTIFICATIONS_QUEUE }), NotificationsModule],
  providers: [ViewingNotifications],
  exports: [ViewingNotifications],
})
export class ViewingNotificationsModule {}
