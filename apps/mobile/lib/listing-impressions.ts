import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { createImpressionBatcher } from '@vehicles-marketplace/api-client';
import type { ImpressionSurface } from '@vehicles-marketplace/validation';
import { apiClient } from './api-client';

export function useListingImpressions(surface: ImpressionSurface) {
  const [batcher] = useState(() =>
    createImpressionBatcher((listingIds) =>
      apiClient.POST('/api/v1/listings/impressions', { body: { surface, listingIds } }),
    ),
  );
  useFocusEffect(useCallback(() => batcher.flush, [batcher]));
  return batcher;
}
