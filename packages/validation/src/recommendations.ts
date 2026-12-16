import { z } from 'zod';
import { SearchResultSchema } from './search/search-result';

const recommendationFields = z.object({
  recommendationId: z.string().regex(/^rec_[0-7][0-9A-HJKMNP-TV-Z]{25}_[1-9][0-9]{0,2}$/),
  algorithmVersion: z.string().regex(/^[a-z][a-z0-9-]{0,39}$/),
  surface: z.enum(['discover_for_you', 'web_home']),
  position: z.number().int().min(1).max(500),
});
export type RecommendationContext = z.infer<typeof recommendationFields>;

const positionMatchesId = ({ recommendationId, position }: RecommendationContext) =>
  recommendationId.endsWith(`_${position}`);

export const RecommendationContextSchema = recommendationFields.refine(positionMatchesId, {
  path: ['position'],
  message: 'Position must match the recommendation ID',
});
export const RecommendationQuerySchema = recommendationFields
  .extend({ position: z.coerce.number().int().min(1).max(500) })
  .refine(positionMatchesId, {
    path: ['position'],
    message: 'Position must match the recommendation ID',
  });

export const HomeRecommendationsSchema = z.object({
  items: z.array(SearchResultSchema),
  recommendations: z.record(z.string(), RecommendationContextSchema),
});
export type HomeRecommendations = z.infer<typeof HomeRecommendationsSchema>;
