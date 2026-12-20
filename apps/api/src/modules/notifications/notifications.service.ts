import { dealerListingAccess } from '../dealers/dealer-access';
import { Injectable } from '@nestjs/common';
import { db, type Notification, type Prisma } from '@vehicles-marketplace/db';
import { createId } from '@vehicles-marketplace/utils';
import {
  DEFAULT_NOTIFICATION_SCHEDULE,
  DIGEST_TYPES,
  NOTIFICATION_TYPES,
  NotificationPayloadSchema,
  defaultNotificationPreference,
  type NotificationPayload,
  type NotificationPreference,
  type NotificationSchedule,
  type NotificationType,
} from '@vehicles-marketplace/validation';

type Transaction = Prisma.TransactionClient;
type NotifyOptions = { tx?: Transaction; eventKey?: string };

@Injectable()
export class NotificationsService {
  /**
   * Call with the domain transaction when emitting from a mutation (including a
   * future first enquiry). The inbox record and delivery requests commit together.
   */
  async notify(
    userId: string,
    type: NotificationType,
    title: string,
    body: string,
    payload: NotificationPayload = {},
    { tx, eventKey = DIGEST_TYPES.has(type) ? createId('nte') : undefined }: NotifyOptions = {},
  ): Promise<boolean> {
    if (!tx)
      return db.$transaction((transaction) =>
        this.notify(userId, type, title, body, payload, { tx: transaction, eventKey }),
      );

    if (DIGEST_TYPES.has(type) && payload.listingId && eventKey) {
      await this.lockSchedule(tx, userId);
      const schedule = await this.schedule(userId, tx);
      if (schedule.cadence === 'DAILY') {
        // Keep the source key across schedule changes, including instant to daily.
        if (
          await tx.notification.findUnique({
            where: { userId_type_eventKey: { userId, type, eventKey } },
            select: { id: true },
          })
        )
          return false;
        const result = await tx.notificationDigestEvent.createMany({
          data: {
            userId,
            type,
            title,
            body,
            payload,
            listingId: payload.listingId,
            eventKey,
            deliverAt: await this.nextDigestAt(tx, schedule),
          },
          skipDuplicates: true,
        });
        return result.count > 0;
      }
      if (
        await tx.notificationDigestEvent.findUnique({
          where: { userId_type_eventKey: { userId, type, eventKey } },
          select: { id: true },
        })
      )
        return false;
    }
    return (await this.notifyRecipients(tx, [userId], type, title, body, payload, eventKey)) > 0;
  }

  async preferences(userId: string, tx: Transaction = db) {
    const rows = await tx.notificationPreference.findMany({ where: { userId } });
    const byType = new Map(rows.map(({ userId: _, ...row }) => [row.type, row]));
    return NOTIFICATION_TYPES.map(
      (type) => byType.get(type) ?? defaultNotificationPreference(type),
    );
  }

  async preference(userId: string, type: NotificationType, tx: Transaction = db) {
    return (
      (await tx.notificationPreference.findUnique({ where: { userId_type: { userId, type } } })) ??
      defaultNotificationPreference(type)
    );
  }

  async updatePreference(userId: string, { type, ...channels }: NotificationPreference) {
    await db.notificationPreference.upsert({
      where: { userId_type: { userId, type } },
      create: { userId, type, ...channels },
      update: channels,
    });
    return { type, ...channels };
  }

  async schedule(userId: string, tx: Transaction = db): Promise<NotificationSchedule> {
    const row = await tx.notificationSchedule.findUnique({
      where: { userId },
      select: { cadence: true, time: true, timeZone: true },
    });
    return row ?? DEFAULT_NOTIFICATION_SCHEDULE;
  }

  async updateSchedule(userId: string, schedule: NotificationSchedule) {
    const timeZone = new Intl.DateTimeFormat('en-GB', {
      timeZone: schedule.timeZone,
    }).resolvedOptions().timeZone;
    const updated = { ...schedule, timeZone };
    await db.$transaction(async (tx) => {
      await this.lockSchedule(tx, userId);
      const previous = await this.schedule(userId, tx);
      await tx.notificationSchedule.upsert({
        where: { userId },
        create: { userId, ...updated },
        update: updated,
      });
      if (
        previous.cadence === updated.cadence &&
        previous.time === updated.time &&
        previous.timeZone === updated.timeZone
      )
        return;
      const now = new Date();
      await tx.notificationDigestEvent.updateMany({
        where: { userId, processedAt: null, deliverAt: { gt: now } },
        data: {
          deliverAt: updated.cadence === 'INSTANT' ? now : await this.nextDigestAt(tx, updated),
        },
      });
    });
    return updated;
  }

  async flushDigests(now = new Date()) {
    const users = await db.notificationDigestEvent.groupBy({
      by: ['userId'],
      where: { processedAt: null, deliverAt: { lte: now } },
      _min: { deliverAt: true },
      orderBy: { _min: { deliverAt: 'asc' } },
      take: 100,
    });
    for (const { userId } of users) {
      await db.$transaction(async (tx) => {
        await this.lockSchedule(tx, userId);
        const events = await tx.notificationDigestEvent.findMany({
          where: { userId, processedAt: null, deliverAt: { lte: now } },
          orderBy: { id: 'asc' },
        });
        const groups = new Map<string, typeof events>();
        for (const event of events) {
          const key = JSON.stringify([event.type, event.listingId, event.deliverAt.toISOString()]);
          const group = groups.get(key) ?? [];
          group.push(event);
          groups.set(key, group);
        }
        const active = await tx.listing.findMany({
          where: {
            id: { in: [...new Set(events.map((event) => event.listingId))] },
            status: { in: ['LIVE', 'RESERVED'] },
            ...dealerListingAccess(userId),
          },
          select: { id: true },
        });
        const activeIds = new Set(active.map(({ id }) => id));
        for (const [key, group] of groups) {
          const first = group[0]!;
          if (!activeIds.has(first.listingId)) continue;
          const payload = NotificationPayloadSchema.parse(first.payload);
          const count = group.length;
          const body =
            first.type === 'NEW_WATCHLIST_DIGEST'
              ? `${payload.listingTitle ?? 'Your advert'} was added to a watchlist ${count} ${count === 1 ? 'time' : 'times'}.`
              : group.map((event) => event.body).join('\n');
          await this.notifyRecipients(
            tx,
            [userId],
            first.type,
            first.title,
            body,
            { ...payload, ...(first.type === 'NEW_WATCHLIST_DIGEST' ? { count } : {}) },
            `digest:${key}`,
          );
        }
        await tx.notificationDigestEvent.updateMany({
          where: { userId, processedAt: null, deliverAt: { lte: now } },
          data: { processedAt: now },
        });
      });
    }
  }

  async list(userId: string, before?: string) {
    const where = { userId, inApp: true };
    const cursor = before && (await db.notification.findFirst({ where: { ...where, id: before } }));
    const [rows, unreadCount] = await Promise.all([
      db.notification.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        ...(cursor ? { cursor: { id: cursor.id }, skip: 1 } : {}),
        take: 26,
      }),
      this.unread(userId),
    ]);
    return {
      items: rows.slice(0, 25).map((row) => this.toItem(row)),
      nextCursor: rows.length > 25 ? rows[24]!.id : undefined,
      unreadCount,
    };
  }

  async read(userId: string, id: string) {
    await db.notification.updateMany({
      where: { id, userId, inApp: true, readAt: null },
      data: { readAt: new Date() },
    });
    return { unreadCount: await this.unread(userId) };
  }

  unread(userId: string) {
    return db.notification.count({ where: { userId, inApp: true, readAt: null } });
  }

  private toItem({ id, type, title, body, payload, readAt, createdAt }: Notification) {
    return {
      id,
      type,
      title,
      body,
      payload: NotificationPayloadSchema.nullable().parse(payload),
      readAt: readAt?.toISOString() ?? null,
      createdAt: createdAt.toISOString(),
    };
  }

  /** Batch immediate notifications for a listing mutation with a large audience. */
  async notifyRecipients(
    tx: Transaction,
    userIds: string[],
    type: NotificationType,
    title: string,
    body: string,
    payload: NotificationPayload,
    eventKey?: string,
  ) {
    if (!userIds.length) return 0;
    const preferences = new Map(
      (
        await tx.notificationPreference.findMany({
          where: { type, userId: { in: userIds } },
        })
      ).map((row) => [row.userId, row]),
    );
    const defaults = defaultNotificationPreference(type);
    const channels = (userId: string) => preferences.get(userId) ?? defaults;
    const recipients = userIds.filter((userId) => {
      const { inAppEnabled, emailEnabled, pushEnabled } = channels(userId);
      return inAppEnabled || emailEnabled || pushEnabled;
    });
    if (!recipients.length) return 0;
    const notifications = await tx.notification.createManyAndReturn({
      data: recipients.map((userId) => ({
        userId,
        type,
        title,
        body,
        payload,
        eventKey,
        listingId: payload.listingId,
        inApp: channels(userId).inAppEnabled,
      })),
      select: { id: true, userId: true },
      skipDuplicates: true,
    });
    const pushRecipients = notifications.filter(({ userId }) => channels(userId).pushEnabled);
    const pushIds = new Map(pushRecipients.map(({ userId, id }) => [userId, id]));
    const devices = pushIds.size
      ? await tx.deviceToken.findMany({
          where: { userId: { in: [...pushIds.keys()] } },
          select: { id: true, userId: true },
        })
      : [];
    const deliveries: Prisma.NotificationDeliveryCreateManyInput[] = devices.map(
      ({ id, userId }) => ({
        notificationId: pushIds.get(userId)!,
        channel: 'PUSH',
        deviceTokenId: id,
      }),
    );
    for (const { id, userId } of notifications)
      if (channels(userId).emailEnabled) deliveries.push({ notificationId: id, channel: 'EMAIL' });
    if (deliveries.length) await tx.notificationDelivery.createMany({ data: deliveries });
    return notifications.length;
  }

  private async lockSchedule(tx: Transaction, userId: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`notifications:${userId}`}, 0))`;
  }

  private async nextDigestAt(tx: Transaction, schedule: NotificationSchedule) {
    // Prisma DateTime columns store UTC timestamps without a time zone.
    // Convert the local wall-clock deadline to UTC after choosing its calendar day.
    const [row] = await tx.$queryRaw<{ deliverAt: Date }[]>`
      WITH deadline AS (
        SELECT (CURRENT_TIMESTAMP AT TIME ZONE ${schedule.timeZone})::date + ${schedule.time}::time AS local
      )
      SELECT (
        CASE WHEN local AT TIME ZONE ${schedule.timeZone} > CURRENT_TIMESTAMP
          THEN local ELSE local + interval '1 day' END
        AT TIME ZONE ${schedule.timeZone} AT TIME ZONE 'UTC'
      ) AS "deliverAt"
      FROM deadline
    `;
    return row!.deliverAt;
  }
}
