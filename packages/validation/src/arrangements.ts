import { z } from 'zod';
import { MoneyPenceSchema } from './common/money';

export const VIEWING_FOLLOWUP_DELAY_MS = 2 * 60 * 60_000;
export const ConversationRoleSchema = z.enum(['buyer', 'seller']);
export const OfferStatusSchema = z.enum([
  'PENDING',
  'ACCEPTED',
  'DECLINED',
  'COUNTERED',
  'WITHDRAWN',
]);
export const ViewingStatusSchema = z.enum(['PENDING', 'ACCEPTED', 'DECLINED', 'RESCHEDULED']);
export const ViewingOutcomeSchema = z.enum(['VIEWED', 'NO_SHOW', 'CANCELLED']);
export const OfferAmountSchema = MoneyPenceSchema.min(1).max(2_147_483_647);
const timeInput = z.iso.datetime({ offset: true });

export const CreateOfferSchema = z.object({ amountPence: OfferAmountSchema });
export const CounterOfferSchema = z.object({ counterAmountPence: OfferAmountSchema });
export const CreateViewingSchema = z.object({ proposedAt: timeInput });
export const SuggestViewingTimeSchema = z.object({ alternativeAt: timeInput });
export const RecordViewingOutcomeSchema = z.object({ outcome: ViewingOutcomeSchema });
export const ViewingsQuerySchema = z.object({ role: ConversationRoleSchema });

export const OfferSchema = CreateOfferSchema.extend({
  id: z.string(),
  conversationId: z.string(),
  buyerId: z.string(),
  counterAmountPence: OfferAmountSchema.nullable(),
  status: OfferStatusSchema,
  respondedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});

export const ViewingRequestSchema = z.object({
  id: z.string(),
  conversationId: z.string(),
  buyerId: z.string(),
  proposedAt: z.iso.datetime(),
  alternativeAt: z.iso.datetime().nullable(),
  confirmedAt: z.iso.datetime().nullable(),
  status: ViewingStatusSchema,
  outcome: ViewingOutcomeSchema.nullable(),
  respondedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});

export const ViewingEntrySchema = z.object({
  viewing: ViewingRequestSchema,
  listingTitle: z.string(),
  participantName: z.string(),
});

export type Offer = z.infer<typeof OfferSchema>;
export type ViewingRequest = z.infer<typeof ViewingRequestSchema>;
export type ViewingOutcome = z.infer<typeof ViewingOutcomeSchema>;
export type ViewingEntry = z.infer<typeof ViewingEntrySchema>;
export type ConversationRole = z.infer<typeof ConversationRoleSchema>;
