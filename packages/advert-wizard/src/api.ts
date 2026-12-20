import type { createApiClient } from '@vehicles-marketplace/api-client';
import {
  ADVERT_STEPS,
  AdvertCompletenessSchema,
  ApiErrorSchema,
  CoverSuggestionSchema,
  DraftAdvertSchema,
  DraftDetailsSchema,
  DraftOptionSchema,
  DraftPriceSchema,
  DraftStateSchema,
  DraftVehicleSchema,
  ListingSchema,
  MediaCoverageSchema,
  MediaSchema,
  PriceAssessmentSchema,
  PriceSimulationResponseSchema,
  VehicleDetailResponseSchema,
  priceInPence,
  type AdvertStep,
  type DraftOptionsQuery,
  type DraftState,
  type MediaCategory,
  type ListListingsQuery,
  type PriceSimulationResponse,
  type UpdateListingRequest,
  type UpdateVehicleRequest,
} from '@vehicles-marketplace/validation';
import { z } from 'zod';

export type WizardApi = ReturnType<typeof createApiClient>;
export type DetailsFields = z.infer<typeof DraftDetailsSchema>;
export type AdvertFields = z.infer<typeof DraftAdvertSchema>;
export type PriceFields = z.infer<typeof DraftPriceSchema>;

export const stepLabel: Record<AdvertStep, string> = {
  vehicle: 'Vehicle',
  details: 'Details',
  photos: 'Photos',
  advert: 'Advert',
  price: 'Price',
  review: 'Review',
  package: 'Package',
  promotion: 'Promotion',
  checkout: 'Checkout',
  publish: 'Publish',
};

export function nextStep(step: Exclude<AdvertStep, 'publish'>) {
  return ADVERT_STEPS[ADVERT_STEPS.indexOf(step) + 1]!;
}

export function checked(result: { response: Response; data?: unknown; error?: unknown }) {
  if (!result.response.ok) {
    const error = ApiErrorSchema.safeParse(result.error);
    throw new Error(
      error.success ? error.data.message : 'Could not complete the request. Try again.',
    );
  }
  return result.data;
}

export function errorMessage(error: unknown) {
  return error instanceof Error && error.message
    ? error.message
    : 'Could not complete the request. Try again.';
}

export async function startDraft(
  api: WizardApi,
  attemptId: string,
  lookupId?: string,
  dealerId?: string,
) {
  return DraftStateSchema.parse(
    checked(await api.POST('/api/v1/listings/drafts', { body: { attemptId, lookupId, dealerId } })),
  );
}

export async function saveDraftVehicle(
  api: WizardApi,
  id: string,
  fields: z.infer<typeof DraftVehicleSchema>,
) {
  return DraftStateSchema.parse(
    checked(
      await api.PATCH('/api/v1/listings/{id}/wizard/vehicle', {
        params: { path: { id } },
        body: DraftVehicleSchema.parse(fields),
      }),
    ),
  );
}

export function detailsDefaults({ listing: { vehicle }, mileageSet }: DraftState): DetailsFields {
  return {
    mileage: mileageSet ? String(vehicle.mileageMiles) : '',
    owners: vehicle.ownersCount === null ? '' : String(vehicle.ownersCount),
    serviceHistory: vehicle.serviceHistoryType ?? '',
    firstRegistered: vehicle.firstRegisteredAt?.slice(0, 10) ?? '',
    conditionNotes: vehicle.conditionNotes ?? '',
    tyreCondition: vehicle.tyreCondition ?? '',
    keysCount: vehicle.keysCount == null ? '' : String(vehicle.keysCount),
    recentMaintenanceNotes: vehicle.recentMaintenanceNotes ?? '',
    additionalNotes: vehicle.additionalNotes ?? '',
  };
}

export async function saveDetails(api: WizardApi, id: string, fields: DetailsFields) {
  checked(
    await api.PATCH('/api/v1/vehicles/{id}', {
      params: { path: { id } },
      body: detailsPatch(fields),
    }),
  );
}

export async function saveListing(api: WizardApi, id: string, patch: UpdateListingRequest) {
  checked(await api.PATCH('/api/v1/listings/{id}', { params: { path: { id } }, body: patch }));
}

export async function generateAdvert(api: WizardApi, id: string, regenerate: boolean) {
  const route = regenerate
    ? '/api/v1/listings/{id}/advert/regenerate'
    : '/api/v1/listings/{id}/advert/generate';
  const result = await api.POST(route, { params: { path: { id } } });
  if (result.response.status === 503) {
    throw new Error(
      'Advert generation is temporarily unavailable. Try again or write your advert manually.',
    );
  }
  return DraftAdvertSchema.parse(checked(result));
}

export async function listingCompleteness(api: WizardApi, id: string, signal: AbortSignal) {
  return AdvertCompletenessSchema.parse(
    checked(
      await api.GET('/api/v1/listings/{id}/completeness', { params: { path: { id } }, signal }),
    ),
  );
}

export async function suggestCoverPhoto(api: WizardApi, id: string) {
  const result = await api.POST('/api/v1/listings/{id}/media/suggest-cover', {
    params: { path: { id } },
  });
  if (result.response.status === 503) {
    throw new Error(
      'AI cover selection is temporarily unavailable. You can choose a cover photo manually.',
    );
  }
  CoverSuggestionSchema.parse(checked(result));
}

export async function setCoverPhoto(api: WizardApi, id: string) {
  checked(await api.PATCH('/api/v1/media/{id}/set-cover', { params: { path: { id } } }));
}

export const advertChecklistLabels: Record<string, string> = {
  mileage: 'Mileage',
  serviceHistory: 'Service history',
  specification: 'Specification',
  recentMaintenance: 'Recent maintenance',
  keysCount: 'Keys',
  tyreCondition: 'Tyre condition',
  conditionNotes: 'Cosmetic condition',
};

export async function saveStepPosition(api: WizardApi, id: string, step: AdvertStep) {
  if (step === 'vehicle' || step === 'photos' || step === 'review' || step === 'publish') {
    await saveListing(api, id, {});
  }
}

export async function draftOptions(api: WizardApi, query: DraftOptionsQuery, signal: AbortSignal) {
  return DraftOptionSchema.array().parse(
    checked(await api.GET('/api/v1/listings/wizard/options', { params: { query }, signal })),
  );
}

export async function relatedPhotos(api: WizardApi, id: string, signal: AbortSignal) {
  const params = { path: { id } };
  const [media, coverage] = await Promise.all([
    api.GET('/api/v1/listings/{id}/media', { params, signal }),
    api.GET('/api/v1/listings/{id}/media/coverage', { params, signal }),
  ]);
  return {
    media: MediaSchema.array().parse(checked(media)),
    coverage: MediaCoverageSchema.parse(checked(coverage)),
  };
}

export async function uploadPhoto(api: WizardApi, id: string, form: FormData) {
  checked(
    await api.POST('/api/v1/listings/{id}/media', {
      params: { path: { id } },
      body: {},
      bodySerializer: () => form,
      headers: { 'Content-Type': null },
    }),
  );
}

export async function changePhotoCategory(api: WizardApi, id: string, category: MediaCategory) {
  checked(await api.PATCH('/api/v1/media/{id}', { params: { path: { id } }, body: { category } }));
}

export async function removePhoto(api: WizardApi, id: string) {
  checked(await api.DELETE('/api/v1/media/{id}', { params: { path: { id } } }));
}

export async function retryPhoto(api: WizardApi, id: string) {
  checked(await api.POST('/api/v1/media/{id}/retry', { params: { path: { id } } }));
}

export async function movePhoto(
  api: WizardApi,
  id: string,
  mediaIds: string[],
  index: number,
  offset: -1 | 1,
) {
  const target = index + offset;
  if (target < 0 || target >= mediaIds.length) return;
  [mediaIds[index], mediaIds[target]] = [mediaIds[target]!, mediaIds[index]!];
  checked(
    await api.PATCH('/api/v1/listings/{id}/media/reorder', {
      params: { path: { id } },
      body: { mediaIds },
    }),
  );
}

export async function listingDetail(api: WizardApi, id: string, signal: AbortSignal) {
  return VehicleDetailResponseSchema.parse(
    checked(await api.GET('/api/v1/listings/{id}/detail', { params: { path: { id } }, signal })),
  );
}

export async function draftPriceGuidance(
  api: WizardApi,
  listingId: string,
  vehicleId: string,
  candidatePricePence: number | undefined,
  signal: AbortSignal,
): Promise<PriceSimulationResponse> {
  if (candidatePricePence === undefined) {
    const assessment = PriceAssessmentSchema.parse(
      checked(
        await api.GET('/api/v1/listings/{id}/price-assessment', {
          params: { path: { id: listingId } },
          signal,
        }),
      ),
    );
    return { assessment, recommendedPricePence: null };
  }
  return PriceSimulationResponseSchema.parse(
    checked(
      await api.POST('/api/v1/vehicles/{id}/price-simulate', {
        params: { path: { id: vehicleId } },
        body: { candidatePricePence },
        signal,
      }),
    ),
  );
}

export async function markListingSold(api: WizardApi, id: string, price: string) {
  const enteredPrice = price.trim();
  const soldPricePence = enteredPrice ? pricePatch({ price: enteredPrice }).pricePence : undefined;
  if (enteredPrice && soldPricePence === undefined) {
    throw new Error('Enter a valid sale price in pounds or leave it blank.');
  }
  checked(
    await api.POST('/api/v1/listings/{id}/status', {
      params: { path: { id } },
      body: { status: 'SOLD', soldPricePence },
    }),
  );
}

export async function sellerListings(
  api: WizardApi,
  status: ListListingsQuery['status'],
  page: number,
  signal: AbortSignal,
) {
  const result = z.object({ items: ListingSchema.array(), totalPages: z.number() });
  return result.parse(
    checked(
      await api.GET('/api/v1/listings', {
        params: { query: { sellerId: 'me', status, page } },
        signal,
      }),
    ),
  );
}

export function detailsPatch(input: DetailsFields): UpdateVehicleRequest {
  const schema = DraftDetailsSchema.shape;
  const mileage = schema.mileage.safeParse(input.mileage);
  const owners = schema.owners.safeParse(input.owners);
  const serviceHistory = schema.serviceHistory.safeParse(input.serviceHistory);
  const firstRegistered = schema.firstRegistered.safeParse(input.firstRegistered);
  const condition = schema.conditionNotes.safeParse(input.conditionNotes);
  const tyres = schema.tyreCondition.safeParse(input.tyreCondition);
  const keys = schema.keysCount.safeParse(input.keysCount);
  const maintenance = schema.recentMaintenanceNotes.safeParse(input.recentMaintenanceNotes);
  const notes = schema.additionalNotes.safeParse(input.additionalNotes);
  return {
    mileageMiles: mileage.success ? Number(mileage.data) : undefined,
    ownersCount: owners.success ? (owners.data ? Number(owners.data) : null) : undefined,
    serviceHistoryType: serviceHistory.success ? serviceHistory.data || null : undefined,
    firstRegisteredAt: firstRegistered.success ? firstRegistered.data || null : undefined,
    conditionNotes: condition.success ? condition.data || null : undefined,
    tyreCondition: tyres.success ? tyres.data || null : undefined,
    keysCount: keys.success ? (keys.data ? Number(keys.data) : null) : undefined,
    recentMaintenanceNotes: maintenance.success ? maintenance.data || null : undefined,
    additionalNotes: notes.success ? notes.data || null : undefined,
  };
}

export function advertPatch(input: AdvertFields): UpdateListingRequest {
  const title = DraftAdvertSchema.shape.title.safeParse(input.title);
  const description = DraftAdvertSchema.shape.description.safeParse(input.description);
  return {
    title: title.success ? title.data : input.title.trim() ? undefined : null,
    description: description.success
      ? description.data
      : input.description.trim()
        ? undefined
        : null,
  };
}

export function pricePatch(input: PriceFields): UpdateListingRequest {
  const price = DraftPriceSchema.safeParse(input);
  return { pricePence: price.success ? priceInPence(price.data.price) : undefined };
}
