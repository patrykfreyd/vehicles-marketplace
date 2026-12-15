import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '@vehicles-marketplace/config';
import { db, type Prisma } from '@vehicles-marketplace/db';
import {
  NotificationPayloadSchema,
  notificationDestination,
} from '@vehicles-marketplace/validation';
import { z } from 'zod';
import { EmailService } from '../auth/email/email.service';
import { NotificationsService } from './notifications.service';

const expoResult = z.discriminatedUnion('status', [
  z.object({ status: z.literal('ok'), id: z.string().optional() }),
  z.object({ status: z.literal('error'), details: z.object({ error: z.string() }).optional() }),
]);
const expoSend = z.object({ data: expoResult });
const expoReceipts = z.object({ data: z.record(z.string(), expoResult) });
const receiptDelay = 15 * 60_000;
const maxAttempts = 5;
const deliveryInclude = {
  deviceToken: true,
  notification: { include: { user: { select: { email: true, emailVerified: true } } } },
} satisfies Prisma.NotificationDeliveryInclude;
type Delivery = Prisma.NotificationDeliveryGetPayload<{ include: typeof deliveryInclude }>;

@Injectable()
export class NotificationDeliveryService {
  private readonly logger = new Logger(NotificationDeliveryService.name);
  private readonly appUrl: string;
  private readonly expoAccessToken: string;

  constructor(
    private readonly notifications: NotificationsService,
    private readonly email: EmailService,
    config: ConfigService<Env, true>,
  ) {
    this.appUrl = config.get('APP_URL', { infer: true });
    this.expoAccessToken = config.get('EXPO_PUSH_ACCESS_TOKEN', { infer: true });
  }

  async dispatch() {
    const rows = await db.notificationDelivery.findMany({
      where: { finishedAt: null, nextAttemptAt: { lte: new Date() } },
      orderBy: { nextAttemptAt: 'asc' },
      take: 100,
      include: deliveryInclude,
    });
    for (let index = 0; index < rows.length; index += 10)
      await Promise.all(rows.slice(index, index + 10).map((row) => this.deliver(row)));
  }

  private async deliver(row: Delivery) {
    const now = new Date();
    const attempts = row.attempts + 1;
    const nextAttemptAt = new Date(now.getTime() + 5 * 60_000);
    const lease = await db.notificationDelivery.updateMany({
      where: { id: row.id, nextAttemptAt: row.nextAttemptAt, finishedAt: null },
      data: { attempts, nextAttemptAt },
    });
    if (!lease.count) return;
    const where = { id: row.id, nextAttemptAt };
    const finish = () =>
      db.notificationDelivery.updateMany({ where, data: { finishedAt: new Date() } });
    const { notification, deviceToken } = row;

    try {
      if (attempts > maxAttempts) {
        await finish();
        return;
      }
      const preference = await this.notifications.preference(
        notification.userId,
        notification.type,
      );
      const payload = NotificationPayloadSchema.nullable().parse(notification.payload);
      if (row.channel === 'EMAIL') {
        if (preference.emailEnabled && notification.user.emailVerified) {
          const destination = notificationDestination(payload);
          const path =
            destination?.kind === 'viewing'
              ? `/viewings?viewingRequestId=${encodeURIComponent(destination.id)}`
              : destination?.kind === 'advert'
                ? `/my-adverts/${encodeURIComponent(destination.id)}`
                : destination?.kind === 'listing'
                  ? `/listings/${encodeURIComponent(destination.id)}`
                  : destination?.kind === 'conversation'
                    ? `/messages/${encodeURIComponent(destination.id)}`
                    : '/notifications';
          await this.email.sendNotificationEmail(
            notification.user.email,
            notification.title,
            notification.body,
            new URL(path, this.appUrl).toString(),
          );
        }
        await finish();
        return;
      }
      // Verify current token ownership immediately before sending to a shared device.
      const currentDevice =
        deviceToken &&
        (await db.deviceToken.findFirst({
          where: { id: deviceToken.id, userId: notification.userId },
          select: { id: true },
        }));
      if (!deviceToken || !currentDevice || (!preference.pushEnabled && !row.receiptId)) {
        await finish();
        return;
      }
      let result: z.infer<typeof expoResult> | undefined;
      if (row.receiptId) {
        const receipts = expoReceipts.parse(
          await this.expo('getReceipts', { ids: [row.receiptId] }),
        );
        result = receipts.data[row.receiptId];
        if (!result) throw new Error('Expo receipt is pending');
      } else {
        result = expoSend.parse(
          await this.expo('send', {
            to: deviceToken.token,
            title: notification.title.slice(0, 120),
            body: notification.body.slice(0, 220),
            data: {
              notificationId: notification.id,
              userId: notification.userId,
              ...payload,
            },
            channelId: 'vehicle-alerts',
          }),
        ).data;
        if (result.status === 'ok' && result.id) {
          await db.notificationDelivery.updateMany({
            where,
            data: {
              receiptId: result.id,
              attempts: 0,
              nextAttemptAt: new Date(Date.now() + receiptDelay),
            },
          });
          return;
        }
      }
      if (result.status === 'error') {
        const error = result.details?.error;
        if (error === 'DeviceNotRegistered') {
          await db.deviceToken.deleteMany({
            where: { id: deviceToken.id, userId: notification.userId },
          });
          return;
        }
        if (!row.receiptId && error === 'MessageRateExceeded') throw new Error(error);
        this.logger.warn(
          `Expo rejected notification delivery ${row.id} (${error ?? 'unknown error'})`,
        );
      }
      await finish();
    } catch {
      if (attempts >= maxAttempts) {
        this.logger.warn(`Notification delivery ${row.id} exhausted its retries`);
        await finish();
      } else {
        await db.notificationDelivery.updateMany({
          where,
          data: { nextAttemptAt: new Date(Date.now() + 30_000 * 2 ** (attempts - 1)) },
        });
      }
    }
  }

  private async expo(action: 'send' | 'getReceipts', data: object): Promise<unknown> {
    const response = await fetch(`https://exp.host/--/api/v2/push/${action}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(this.expoAccessToken ? { Authorization: `Bearer ${this.expoAccessToken}` } : {}),
      },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`Expo returned ${response.status}`);
    return response.json();
  }
}
