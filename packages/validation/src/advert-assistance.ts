import { z } from 'zod';

export const AdvertCompletenessSchema = z.object({
  score: z.number().int().min(0).max(100),
  items: z.array(
    z.object({
      field: z.string().min(1),
      status: z.enum(['OK', 'WARNING']),
      message: z.string().min(1).optional(),
    }),
  ),
});
export type AdvertCompleteness = z.infer<typeof AdvertCompletenessSchema>;

export const CoverSuggestionSchema = z.object({ coverMediaId: z.string().min(1) });
