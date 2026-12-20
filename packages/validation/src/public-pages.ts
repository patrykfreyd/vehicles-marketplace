import { z } from 'zod';

const slug = z
  .string()
  .trim()
  .max(150)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and hyphens');
export const ArticleInputSchema = z.object({
  slug,
  title: z.string().trim().min(1).max(160),
  bodyMarkdown: z.string().trim().min(1).max(50_000),
  relatedMakeId: slug.optional(),
  relatedModelId: slug.optional(),
  publish: z.boolean(),
});
export type ArticleInput = z.infer<typeof ArticleInputSchema>;

export const ArticleSummarySchema = z.object({
  slug,
  title: z.string(),
  publishedAt: z.iso.datetime().nullable(),
});
export const ArticleSchema = ArticleSummarySchema.extend({
  id: z.string(),
  bodyMarkdown: z.string(),
  relatedMakeId: slug.nullable(),
  relatedModelId: slug.nullable(),
});
export type Article = z.infer<typeof ArticleSchema>;

export const SitemapEntrySchema = z.object({
  path: z.string(),
  updatedAt: z.iso.datetime(),
});

export const PublicListingPageSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string().min(0).nullable(),
  status: z.enum(['LIVE', 'RESERVED']),
  verifiedVehicle: z.boolean().optional(),
  verifiedSeller: z.boolean().optional(),
  dealer: z
    .object({
      id: z.string(),
      businessName: z.string(),
      rating: z.number().nullable(),
      reviewCount: z.number().int(),
    })
    .optional(),
  pricePence: z.number().int(),
  location: z.string().min(0).nullable(),
  images: z.array(z.string()),
  mileageMiles: z.number().int(),
  firstRegisteredAt: z.iso.datetime().nullable(),
  make: z.string().optional(),
  model: z.string().optional(),
  fuel: z.string().optional(),
  bodyStyle: z.string().optional(),
  derivativeId: z.string().optional(),
  researchPath: z.string().optional(),
});
export type PublicListingPage = z.infer<typeof PublicListingPageSchema>;
