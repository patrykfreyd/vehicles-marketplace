import { z } from 'zod';

const id = z.string().min(1).max(128);
export const ReportEntityTypeSchema = z.enum(['LISTING', 'USER', 'MESSAGE', 'REVIEW']);
export const ReportReasonSchema = z.enum([
  'MISLEADING_LISTING',
  'INAPPROPRIATE_CONTENT',
  'SUSPECTED_SCAM',
  'ALREADY_SOLD',
  'SPAM',
  'HARASSMENT',
  'OTHER',
]);
export const REPORT_REASON_LABELS: Record<z.infer<typeof ReportReasonSchema>, string> = {
  MISLEADING_LISTING: 'Misleading listing',
  INAPPROPRIATE_CONTENT: 'Inappropriate content',
  SUSPECTED_SCAM: 'Suspected scam',
  ALREADY_SOLD: 'Already sold',
  SPAM: 'Spam',
  HARASSMENT: 'Harassment',
  OTHER: 'Other',
};
export const ReportRequestSchema = z.object({
  entityType: ReportEntityTypeSchema,
  entityId: id,
  reason: ReportReasonSchema,
  details: z.string().trim().max(4000).optional(),
});
export type ReportRequest = z.infer<typeof ReportRequestSchema>;
export const FraudFlagTypeSchema = z.enum([
  'DUPLICATE_PHOTO_SUSPECTED',
  'SUSPICIOUSLY_LOW_PRICE',
  'DUPLICATE_REGISTRATION',
  'DEALER_VOLUME_HEURISTIC',
  'SUSPECTED_OFFPLATFORM_CONTACT',
  'UNUSUAL_LOCATION_CHANGE',
]);
export const ModerationSourceSchema = z.enum(['REPORT', 'FRAUD_FLAG']);
export const ModerationSeveritySchema = z.enum(['LOW', 'MEDIUM', 'HIGH']);
export const ModerationActionTypeSchema = z.enum([
  'DISMISS',
  'WARN',
  'SUSPEND_LISTING',
  'HIDE_REVIEW',
  'BAN_USER',
]);
export const ModerationQueueQuerySchema = z.object({
  source: ModerationSourceSchema.optional(),
  entityType: ReportEntityTypeSchema.optional(),
  reason: z.union([ReportReasonSchema, FraudFlagTypeSchema]).optional(),
  severity: ModerationSeveritySchema.optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});
export type ModerationQueueQuery = z.infer<typeof ModerationQueueQuerySchema>;
export const ModerationItemSchema = z.object({
  id,
  source: ModerationSourceSchema,
  entityType: ReportEntityTypeSchema,
  entityId: id,
  reason: z.union([ReportReasonSchema, FraudFlagTypeSchema]),
  details: z.string().nullable(),
  status: z.enum(['OPEN', 'RESOLVED', 'DISMISSED', 'CONFIRMED']),
  severity: ModerationSeveritySchema,
  createdAt: z.iso.datetime(),
  reporterId: id.optional(),
});
export type ModerationItem = z.infer<typeof ModerationItemSchema>;
export const ModerationActionSchema = z.object({
  id,
  moderatorId: id,
  entityType: ReportEntityTypeSchema,
  entityId: id,
  action: ModerationActionTypeSchema,
  reason: z.string().nullable(),
  sourceId: id,
  source: ModerationSourceSchema,
  targetUserId: id.nullable(),
  createdAt: z.iso.datetime(),
});
export const ModerationQueueRowSchema = ModerationItemSchema.extend({
  content: z
    .object({
      title: z.string(),
      text: z.string(),
      userId: id,
      userName: z.string().nullable(),
      banned: z.boolean(),
      listingStatus: z.string().optional(),
    })
    .nullable(),
});
export const ModerationQueueSchema = z.object({
  items: z.array(ModerationQueueRowSchema),
  total: z.number().int(),
  page: z.number().int(),
  totalPages: z.number().int(),
});
export const ModerationHistorySchema = z.object({
  items: z.array(ModerationItemSchema),
  actions: z.array(ModerationActionSchema),
});
export const ModerationDecisionSchema = z.object({
  action: ModerationActionTypeSchema,
  reason: z.string().trim().max(4000).optional(),
});
export type ModerationDecision = z.infer<typeof ModerationDecisionSchema>;
export const BlockedUserSchema = z.object({
  id,
  displayName: z.string(),
  createdAt: z.iso.datetime(),
});
export const ModerationAppealRequestSchema = z.object({
  email: z.email().max(254),
  details: z.string().trim().min(10).max(4000),
});
export const ModerationAppealSchema = ModerationAppealRequestSchema.extend({
  id,
  createdAt: z.iso.datetime(),
});
export const ModerationSuccessSchema = z.object({ id });
