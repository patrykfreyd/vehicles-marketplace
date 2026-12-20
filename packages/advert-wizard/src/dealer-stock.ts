import {
  DraftPriceSchema,
  ListingSchema,
  priceInPence,
  type ListingStatus,
} from '@vehicles-marketplace/validation';
import { checked, type WizardApi } from './api';

export const dealerStockTransitions: Partial<Record<ListingStatus, ListingStatus[]>> = {
  LIVE: ['PAUSED', 'RESERVED', 'SOLD', 'ARCHIVED'],
  PAUSED: ['LIVE', 'RESERVED', 'ARCHIVED'],
  RESERVED: ['LIVE', 'SOLD', 'ARCHIVED'],
};

export const stockStatusLabels: Partial<Record<ListingStatus, string>> = {
  LIVE: 'Make live',
  PAUSED: 'Pause advert',
  RESERVED: 'Reserve vehicle',
  SOLD: 'Mark sold',
  ARCHIVED: 'Archive advert',
};

export async function loadDealerAdvert(api: WizardApi, id: string) {
  return ListingSchema.parse(
    checked(await api.GET('/api/v1/listings/{id}', { params: { path: { id } } })),
  );
}

export async function updateDealerAdvert(
  api: WizardApi,
  id: string,
  fields: { title: string; description: string; price: string },
) {
  const { price } = DraftPriceSchema.parse({ price: fields.price });
  return ListingSchema.parse(
    checked(
      await api.PATCH('/api/v1/listings/{id}', {
        params: { path: { id } },
        body: {
          title: fields.title.trim(),
          description: fields.description.trim(),
          pricePence: priceInPence(price),
        },
      }),
    ),
  );
}

export async function changeDealerAdvertStatus(api: WizardApi, id: string, status: ListingStatus) {
  return ListingSchema.parse(
    checked(
      await api.POST('/api/v1/listings/{id}/status', {
        params: { path: { id } },
        body: { status },
      }),
    ),
  );
}
