import { z } from 'zod';
import { SearchRequestSchema } from '@vehicles-marketplace/validation';
import { CatalogueSlugSchema } from '../common/slug';
import { DerivativeSchema } from '../entities/derivative';
import { CatalogueStatusSchema } from '../enums/catalogue-status';

export const PublicReliabilitySchema = z.object({
  id: z.string(),
  title: z.string(),
  body: z.string(),
  source: z.object({ name: z.string(), url: z.string().nullable() }),
});

const ResearchLinkSchema = z.object({ label: z.string(), path: z.string() });
const CatalogueSpecsSchema = DerivativeSchema.omit({
  status: true,
  confidence: true,
  reviewed: true,
  completenessScore: true,
  aliases: true,
});

export const ResearchPageSchema = z.object({
  type: z.enum(['RESEARCH', 'MAKE', 'MODEL', 'GENERATION', 'DERIVATIVE', 'ENGINE']),
  catalogueId: z.string().optional(),
  title: z.string(),
  description: z.string(),
  path: z.string(),
  breadcrumb: z.array(ResearchLinkSchema),
  children: z.array(ResearchLinkSchema),
  search: SearchRequestSchema.optional(),
  derivative: CatalogueSpecsSchema.optional(),
  equipment: z
    .array(z.object({ name: z.string(), fitment: z.enum(['STANDARD', 'OPTIONAL']) }))
    .optional(),
  reliability: z.array(PublicReliabilitySchema).optional(),
  engine: ResearchLinkSchema.optional(),
});
export type ResearchPage = z.infer<typeof ResearchPageSchema>;

export const ResearchPathQuerySchema = z.object({
  path: z
    .string()
    .max(800)
    .refine(
      (value) => value.split('/').every((part) => CatalogueSlugSchema.safeParse(part).success),
      'Expected slash-separated catalogue slug segments',
    )
    .optional(),
});

export const MarketPricesSchema = z.object({
  count: z.number().int().nonnegative(),
  minPence: z.number().nullable(),
  medianPence: z.number().nullable(),
  maxPence: z.number().nullable(),
});

export const ReliabilityNoteRequestSchema = z.object({
  scope: z.enum(['DERIVATIVE', 'ENGINE']),
  title: z.string().trim().min(1).max(160),
  body: z.string().trim().min(1).max(5000),
});

export const ReliabilityActionSchema = z.enum(['review', 'confirm', 'approve', 'reject']);
export const ReliabilityReviewSchema = z
  .object({
    action: ReliabilityActionSchema,
    sourceName: z.string().trim().min(1).max(160).optional(),
    sourceUrl: z
      .url({ protocol: /^https?$/ })
      .max(1000)
      .optional(),
  })
  .refine((value) => value.action !== 'confirm' || value.sourceName, {
    message: 'A source name is required to confirm the note',
    path: ['sourceName'],
  });
export type ReliabilityReview = z.infer<typeof ReliabilityReviewSchema>;
export type ReliabilityNoteRequest = z.infer<typeof ReliabilityNoteRequestSchema>;
export const ReliabilityNoteSchema = PublicReliabilitySchema.extend({
  scope: ReliabilityNoteRequestSchema.shape.scope,
  source: PublicReliabilitySchema.shape.source.nullable(),
  status: CatalogueStatusSchema,
});
export type ReliabilityNote = z.infer<typeof ReliabilityNoteSchema>;
