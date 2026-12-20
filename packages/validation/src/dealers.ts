import { z } from 'zod';
import { ListingStatusSchema } from './enums/listing-status';

export const DealerRoleSchema = z.enum(['OWNER', 'MANAGER', 'STAFF']);
export const DealerInviteRoleSchema = z.enum(['MANAGER', 'STAFF']);
export const DealerProfileInputSchema = z.object({
  businessName: z.string().trim().min(2).max(200),
  description: z.string().trim().max(5000).nullable().optional(),
  logoUrl: z
    .url({ protocol: /^https?$/ })
    .max(2048)
    .nullable()
    .optional(),
});
export const DealerProfileSchema = DealerProfileInputSchema.extend({
  id: z.string(),
  description: z.string().nullable(),
  logoUrl: z.string().nullable(),
  companiesHouseNumber: z.string().nullable(),
  verifiedAt: z.iso.datetime().nullable(),
  rating: z.number().nullable(),
  reviewCount: z.number().int(),
  ratingDistribution: z.array(z.object({ rating: z.number().int(), count: z.number().int() })),
});
export const DealerMembershipSchema = z.object({
  dealerId: z.string(),
  businessName: z.string(),
  role: DealerRoleSchema,
});
export const DealerStaffSchema = z.object({
  userId: z.string(),
  displayName: z.string().nullable(),
  email: z.string(),
  role: DealerRoleSchema,
});
export const DealerInvitationSchema = z.object({
  id: z.string(),
  dealerId: z.string(),
  businessName: z.string(),
  email: z.string(),
  role: DealerInviteRoleSchema,
  expiresAt: z.iso.datetime(),
});
export const DealerInviteSchema = z.object({
  email: z.email().toLowerCase(),
  role: DealerInviteRoleSchema,
});
export const DealerRoleInputSchema = z.object({ role: DealerInviteRoleSchema });
export const DealerVerifySchema = z.object({
  companyNumber: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{8}$/),
});
export const ReviewInputSchema = z.object({
  rating: z.number().int().min(1).max(5),
  title: z.string().trim().max(120).nullable().optional(),
  comment: z.string().trim().max(4000).nullable().optional(),
});
export const ReviewReplySchema = z.object({ reply: z.string().trim().min(1).max(4000).nullable() });
export const DealerReviewSchema = ReviewInputSchema.extend({
  id: z.string(),
  reviewerId: z.string(),
  reviewerName: z.string(),
  title: z.string().nullable(),
  comment: z.string().nullable(),
  reply: z.string().nullable(),
  repliedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  helpfulCount: z.number().int(),
  helpful: z.boolean(),
  mine: z.boolean(),
});
export const DealerReviewPageSchema = z.object({
  items: z.array(DealerReviewSchema),
  total: z.number().int(),
  page: z.number().int(),
});
export const DealerInventoryItemSchema = z.object({
  id: z.string(),
  title: z.string().nullable(),
  registration: z.string(),
  status: ListingStatusSchema,
  pricePence: z.number(),
  mileageMiles: z.number(),
});
export const DealerInventorySchema = z.object({
  items: z.array(DealerInventoryItemSchema),
  total: z.number().int(),
  page: z.number().int(),
});
export const DealerBulkReportSchema = z.object({
  id: z.string(),
  status: z.enum(['QUEUED', 'PROCESSING', 'COMPLETED', 'FAILED']),
  totalRows: z.number(),
  recordsCreated: z.number(),
  warnings: z.number(),
  errors: z.number(),
  rows: z.array(
    z.object({
      rowNumber: z.number(),
      registration: z.string(),
      listingId: z.string().nullable(),
      warnings: z.array(z.string()),
      errors: z.array(z.string()),
    }),
  ),
});
export const DealerPerformanceSchema = z.object({
  impressions: z.number(),
  views: z.number(),
  enquiries: z.number(),
  listings: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      impressions: z.number(),
      views: z.number(),
      enquiries: z.number(),
      ctr: z.number().nullable(),
      advertScore: z.number(),
      underperforming: z.boolean(),
      overpriced: z.boolean(),
      missingPhotos: z.boolean(),
      highDemand: z.boolean(),
    }),
  ),
  coach: z.string(),
});
export const DealerPageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
});
export const DealerIdSchema = z.object({ id: z.string() });
export const DEALER_BULK_QUEUE = 'dealer-bulk-upload';
export type DealerBulkReport = z.infer<typeof DealerBulkReportSchema>;
export type DealerReview = z.infer<typeof DealerReviewSchema>;
export type DealerPerformance = z.infer<typeof DealerPerformanceSchema>;
