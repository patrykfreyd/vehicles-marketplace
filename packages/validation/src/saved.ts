import { z } from 'zod';
import { PageResponseSchema } from './common/pagination';
import { SearchRequestSchema } from './search/search-request';
import { SearchResponseSchema, SearchResultSchema } from './search/search-result';

export const SavedListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const SavedListingPageSchema = PageResponseSchema(SearchResultSchema);

export const CollectionNameSchema = z.string().trim().min(1).max(80);
export const CreateCollectionSchema = z.object({ name: CollectionNameSchema });
export const UpdateCollectionSchema = CreateCollectionSchema;

export const CollectionSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  createdAt: z.string().datetime(),
  itemCount: z.number().int().nonnegative(),
  items: z.array(SearchResultSchema),
});
export const CollectionsResponseSchema = z.object({ items: z.array(CollectionSchema) });

export const SavedSearchSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  filters: SearchRequestSchema,
  notificationsEnabled: z.boolean(),
  lastNotifiedAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});
export const SavedSearchesResponseSchema = z.object({ items: z.array(SavedSearchSchema) });
export const CreateSavedSearchSchema = z.object({
  name: z.string().trim().min(1).max(80),
  filters: SearchRequestSchema,
});
export const UpdateSavedSearchSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    notificationsEnabled: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'Provide a change.' });

export const RecentlyViewedResponseSchema = z.object({
  items: z.array(SearchResultSchema),
});
export const RecentlyViewedRecordSchema = z.object({
  listingId: z.string().min(1),
  viewedAt: z.string().datetime(),
});
export const DeleteSavedItemResponseSchema = z.object({ deleted: z.literal(true) });
export const CollectionItemResponseSchema = z.object({
  collectionId: z.string().min(1),
  listingId: z.string().min(1),
  added: z.boolean(),
});

export type SavedListQuery = z.infer<typeof SavedListQuerySchema>;
export type SavedListingPage = z.infer<typeof SavedListingPageSchema>;
export type Collection = z.infer<typeof CollectionSchema>;
export type CollectionsResponse = z.infer<typeof CollectionsResponseSchema>;
export type SavedSearch = z.infer<typeof SavedSearchSchema>;
export type SavedSearchesResponse = z.infer<typeof SavedSearchesResponseSchema>;
export type CreateSavedSearch = z.infer<typeof CreateSavedSearchSchema>;
export type UpdateSavedSearch = z.infer<typeof UpdateSavedSearchSchema>;
export type RecentlyViewedResponse = z.infer<typeof RecentlyViewedResponseSchema>;
export { SearchResponseSchema as SavedSearchRunResponseSchema };
