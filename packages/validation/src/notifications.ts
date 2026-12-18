import { z } from 'zod';

export const NOTIFICATION_TYPES = [
  'NEW_MATCH',
  'PRICE_REDUCTION',
  'HIGH_INTEREST',
  'NEW_ALTERNATIVE',
  'AVAILABILITY_SOLD',
  'NEW_WATCHLIST_DIGEST',
  'TRAFFIC_SPIKE',
  'NO_ENQUIRY_REMINDER',
  'COMPETITOR_PRICE_DROP',
  'NEW_ENQUIRY',
  'NEW_MESSAGE',
  'OFFER_RECEIVED',
  'OFFER_ACCEPTED',
  'OFFER_DECLINED',
  'OFFER_COUNTERED',
  'VIEWING_REQUESTED',
  'VIEWING_ACCEPTED',
  'VIEWING_ALTERNATIVE_SUGGESTED',
  'VIEWING_REMINDER',
  'VIEWING_FOLLOWUP',
  'MODERATION_WARNING',
] as const;
export const NotificationTypeSchema = z.enum(NOTIFICATION_TYPES);
export type NotificationType = z.infer<typeof NotificationTypeSchema>;

export const NOTIFICATION_LABELS: Record<NotificationType, string> = {
  NEW_MATCH: 'Saved search matches',
  PRICE_REDUCTION: 'Watchlist price drops',
  HIGH_INTEREST: 'High interest in watched cars',
  NEW_ALTERNATIVE: 'Cheaper alternatives',
  AVAILABILITY_SOLD: 'Watched cars sold',
  NEW_WATCHLIST_DIGEST: 'New watchlist adds',
  TRAFFIC_SPIKE: 'Advert traffic spikes',
  NO_ENQUIRY_REMINDER: 'No-enquiry reminders',
  COMPETITOR_PRICE_DROP: 'Competitor price drops',
  NEW_ENQUIRY: 'New enquiries',
  NEW_MESSAGE: 'New messages',
  OFFER_RECEIVED: 'New offers',
  OFFER_ACCEPTED: 'Accepted offers',
  OFFER_DECLINED: 'Declined offers',
  OFFER_COUNTERED: 'Counteroffers',
  VIEWING_REQUESTED: 'Viewing requests',
  VIEWING_ACCEPTED: 'Confirmed viewings',
  VIEWING_ALTERNATIVE_SUGGESTED: 'Alternative viewing times',
  VIEWING_REMINDER: 'Viewing reminders',
  VIEWING_FOLLOWUP: 'Viewing follow-ups',
  MODERATION_WARNING: 'Moderation warnings',
};

export const DIGEST_TYPES: ReadonlySet<NotificationType> = new Set([
  'NEW_WATCHLIST_DIGEST',
  'TRAFFIC_SPIKE',
  'COMPETITOR_PRICE_DROP',
]);

const emailByDefault: ReadonlySet<NotificationType> = new Set([
  'NEW_ENQUIRY',
  'PRICE_REDUCTION',
  'AVAILABILITY_SOLD',
  'MODERATION_WARNING',
]);

export const NotificationPreferenceSchema = z.object({
  type: NotificationTypeSchema,
  inAppEnabled: z.boolean(),
  pushEnabled: z.boolean(),
  emailEnabled: z.boolean(),
});
export type NotificationPreference = z.infer<typeof NotificationPreferenceSchema>;

export function defaultNotificationPreference(type: NotificationType): NotificationPreference {
  return { type, inAppEnabled: true, pushEnabled: true, emailEnabled: emailByDefault.has(type) };
}

export const NotificationScheduleSchema = z.object({
  cadence: z.enum(['DAILY', 'INSTANT']),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  timeZone: z
    .string()
    .min(1)
    .max(100)
    .refine((value) => {
      if (!/^[a-zA-Z_]+(?:\/[a-zA-Z0-9_+-]+)*$/.test(value)) return false;
      try {
        new Intl.DateTimeFormat('en-GB', { timeZone: value });
        return true;
      } catch {
        return false;
      }
    }, 'Enter a time zone such as Europe/London.'),
});
export type NotificationSchedule = z.infer<typeof NotificationScheduleSchema>;
export const DEFAULT_NOTIFICATION_SCHEDULE: NotificationSchedule = {
  cadence: 'DAILY',
  time: '17:00',
  timeZone: 'Europe/London',
};

export const NotificationSettingsSchema = z.object({
  schedule: NotificationScheduleSchema,
  preferences: z.array(NotificationPreferenceSchema),
});
export type NotificationSettings = z.infer<typeof NotificationSettingsSchema>;

export const NotificationPayloadSchema = z.object({
  listingId: z.string().optional(),
  conversationId: z.string().optional(),
  viewingRequestId: z.string().optional(),
  savedSearchId: z.string().optional(),
  listingTitle: z.string().optional(),
  sellerAdvert: z.boolean().optional(),
  count: z.number().int().positive().optional(),
});
export type NotificationPayload = z.infer<typeof NotificationPayloadSchema>;

export const NotificationSchema = z.object({
  id: z.string(),
  type: NotificationTypeSchema,
  title: z.string(),
  body: z.string(),
  payload: NotificationPayloadSchema.nullable(),
  readAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export type MarketplaceNotification = z.infer<typeof NotificationSchema>;

export const NotificationListQuerySchema = z.object({ before: z.string().min(1).optional() });
export const NotificationUnreadSchema = z.object({ unreadCount: z.number().int().nonnegative() });
export const NotificationPageSchema = NotificationUnreadSchema.extend({
  items: z.array(NotificationSchema),
  nextCursor: z.string().optional(),
});

const expoPushToken = z
  .string()
  .max(256)
  .regex(/^(ExpoPushToken|ExponentPushToken)\[[\w-]+\]$/);
export const RegisterDeviceTokenSchema = z.object({
  token: expoPushToken,
  platform: z.enum(['ios', 'android']),
});
export const RemoveDeviceTokenSchema = z.object({ token: expoPushToken });

export function notificationDestination(payload: NotificationPayload | null) {
  if (payload?.viewingRequestId) return { kind: 'viewing' as const, id: payload.viewingRequestId };
  if (payload?.conversationId) return { kind: 'conversation' as const, id: payload.conversationId };
  if (payload?.listingId)
    return {
      kind: payload.sellerAdvert ? ('advert' as const) : ('listing' as const),
      id: payload.listingId,
    };
  return undefined;
}
