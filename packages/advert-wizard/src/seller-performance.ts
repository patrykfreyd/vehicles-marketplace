import { useCallback, useState } from 'react';
import {
  AdvertScoreSchema,
  CompetitorIntelligenceSchema,
  DraftPriceSchema,
  DraftAdvertSchema,
  ListingFunnelSchema,
  ListingSchema,
  SellerCoachSchema,
  priceInPence,
  type AdvertScore,
  type CoachAction,
  type FunnelCounts,
  type FunnelRange,
  type CompetitorIntelligence,
  type Listing,
  type ListingFunnel,
  type PriceSimulationResponse,
  type UpdateVehicleRequest,
} from '@vehicles-marketplace/validation';
import { checked, draftPriceGuidance, generateAdvert, saveListing, type WizardApi } from './api';
import { useWizardAction, useWizardResource } from './hooks';

export const funnelLabels: Record<keyof FunnelCounts, string> = {
  searchImpressions: 'Search appearances',
  feedImpressions: 'Feed impressions',
  views: 'Advert views',
  likes: 'Likes',
  watchlists: 'Watchlists',
  messages: 'Enquiries',
  viewingRequests: 'Viewing requests',
};

export const timelineMetrics = ['impressions', 'views', 'likes', 'watchlists', 'messages'] as const;
export type TimelineMetric = (typeof timelineMetrics)[number];
export const timelineLabels = { ...funnelLabels, impressions: 'Impressions' };

export function funnelStages(funnel: ListingFunnel) {
  const stages = (Object.entries(funnelLabels) as [keyof FunnelCounts, string][]).map(
    ([key, label]) => ({ label, value: funnel[key] }),
  );
  const peak = Math.max(1, ...stages.map(({ value }) => value));
  return stages.map((stage) => ({ ...stage, width: `${(stage.value / peak) * 100}%` as const }));
}

export const scoreLabels: Record<keyof AdvertScore['breakdown'], string> = {
  price: 'Price',
  photos: 'Photos',
  description: 'Description',
  completeness: 'Completeness',
  engagement: 'Engagement',
  sellerResponsiveness: 'Seller responsiveness',
};

export const coachActionLabels: Record<CoachAction, string> = {
  CHANGE_COVER_PHOTO: 'Change cover photo',
  REVIEW_PRICE: 'Review price',
  ADD_PHOTOS: 'Add photos',
  IMPROVE_DESCRIPTION: 'Improve description',
  COMPLETE_SPECIFICATION: 'Add service history',
};

export const serviceHistoryOptions = [
  { value: 'FULL', label: 'Full service history' },
  { value: 'PARTIAL', label: 'Partial service history' },
  { value: 'NONE', label: 'No service history' },
] as const;

export function timelineSeries(timeline: ListingFunnel['timeline'], metric: TimelineMetric) {
  const stride = Math.max(1, Math.ceil(timeline.length / 35));
  const value = (point: ListingFunnel['timeline'][number]) =>
    metric === 'impressions' ? point.searchImpressions + point.feedImpressions : point[metric];
  return Array.from({ length: Math.ceil(timeline.length / stride) }, (_, index) => {
    const group = timeline.slice(index * stride, (index + 1) * stride);
    return {
      start: group[0]!.start,
      end: group.at(-1)!.start,
      value: group.reduce((sum, point) => sum + value(point), 0),
    };
  });
}

export function performanceDate(iso: string, hourly = false) {
  return new Intl.DateTimeFormat(
    'en-GB',
    hourly
      ? { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }
      : { day: 'numeric', month: 'short', timeZone: 'UTC' },
  ).format(new Date(iso));
}

function ordinal(value: number | null) {
  if (value === null) return '—';
  const suffix =
    value % 100 >= 11 && value % 100 <= 13
      ? 'th'
      : ({ 1: 'st', 2: 'nd', 3: 'rd' }[value % 10] ?? 'th');
  return `${value}${suffix}`;
}

export function competitorRows(market: CompetitorIntelligence) {
  const percentile = (value: number | null) =>
    value === null ? '—' : `${ordinal(value)} percentile`;
  return [
    ['Price rank', market.priceRank === null ? '—' : `${ordinal(market.priceRank)} cheapest`],
    ['Mileage rank', market.mileageRank === null ? '—' : `${ordinal(market.mileageRank)} lowest`],
    ['Recorded equipment', percentile(market.specificationPercentile)],
    ['View rate', percentile(market.engagementPercentile)],
    ['Median days advertised', market.medianDaysAdvertised ?? '—'],
    ['Your days advertised', market.daysAdvertised ?? '—'],
  ] as const;
}

export function useSellerPerformance(api: WizardApi, id: string) {
  const [range, setRange] = useState<FunnelRange>('7d');
  const [showCoach, setShowCoach] = useState(false);
  const funnel = useWizardResource(
    useCallback(
      async (signal) =>
        ListingFunnelSchema.parse(
          checked(
            await api.GET('/api/v1/listings/{id}/funnel', {
              params: { path: { id }, query: { range } },
              signal,
            }),
          ),
        ),
      [api, id, range],
    ),
  );
  const score = useWizardResource(
    useCallback(
      async (signal) =>
        AdvertScoreSchema.parse(
          checked(
            await api.GET('/api/v1/listings/{id}/advert-score', {
              params: { path: { id } },
              signal,
            }),
          ),
        ),
      [api, id],
    ),
  );
  const competitors = useWizardResource(
    useCallback(
      async (signal) =>
        CompetitorIntelligenceSchema.parse(
          checked(
            await api.GET('/api/v1/listings/{id}/competitor-intelligence', {
              params: { path: { id } },
              signal,
            }),
          ),
        ),
      [api, id],
    ),
  );
  const listing = useWizardResource(
    useCallback(
      async (signal) =>
        ListingSchema.parse(
          checked(
            await api.GET('/api/v1/listings/{id}', {
              params: { path: { id } },
              signal,
            }),
          ),
        ),
      [api, id],
    ),
    Boolean(score.data),
  );
  const coach = useWizardResource(
    useCallback(
      async (signal) =>
        SellerCoachSchema.parse(
          checked(
            await api.GET('/api/v1/listings/{id}/coach', {
              params: { path: { id } },
              signal,
            }),
          ),
        ),
      [api, id],
    ),
    showCoach,
  );
  return {
    range,
    setRange,
    funnel,
    score,
    competitors,
    listing,
    coach,
    showCoach,
    requestCoach() {
      if (showCoach) coach.reload();
      else setShowCoach(true);
    },
  };
}

export function useSellerCoachEditor(api: WizardApi, listing: Listing, onSaved: () => void) {
  const [price, setPrice] = useState(
    listing.pricePence > 0 ? String(listing.pricePence / 100) : '',
  );
  const [quote, setQuote] = useState<{ candidate: number; response: PriceSimulationResponse }>();
  const [title, setTitle] = useState(listing.title ?? '');
  const [description, setDescription] = useState(listing.description ?? '');
  const [serviceHistory, setServiceHistory] = useState<UpdateVehicleRequest['serviceHistoryType']>(
    listing.vehicle.serviceHistoryType,
  );
  const action = useWizardAction();
  const priceInput = DraftPriceSchema.safeParse({ price });
  const candidate = priceInput.success ? priceInPence(priceInput.data.price) : null;
  const validDescription = DraftAdvertSchema.safeParse({ title, description }).success;
  return {
    ...action,
    price,
    validPrice: candidate !== null,
    simulation: quote?.candidate === candidate ? quote.response : undefined,
    title,
    setTitle,
    description,
    validDescription,
    setDescription,
    serviceHistory,
    setServiceHistory,
    changePrice: setPrice,
    simulate() {
      if (candidate === null) return;
      return action.run(async () => {
        const response = await draftPriceGuidance(
          api,
          listing.id,
          listing.vehicleId,
          candidate,
          new AbortController().signal,
        );
        setQuote({ candidate, response });
      });
    },
    savePrice() {
      if (candidate === null || quote?.candidate !== candidate) return;
      return action.run(async () => {
        await saveListing(api, listing.id, { pricePence: candidate });
        onSaved();
      });
    },
    regenerate() {
      return action.run(async () => {
        const result = await generateAdvert(api, listing.id, true);
        setTitle(result.title);
        setDescription(result.description);
      });
    },
    saveDescription() {
      return action.run(async () => {
        await saveListing(api, listing.id, DraftAdvertSchema.parse({ title, description }));
        onSaved();
      });
    },
    saveHistory() {
      return action.run(async () => {
        checked(
          await api.PATCH('/api/v1/vehicles/{id}', {
            params: { path: { id: listing.vehicleId } },
            body: { serviceHistoryType: serviceHistory },
          }),
        );
        onSaved();
      });
    },
  };
}
