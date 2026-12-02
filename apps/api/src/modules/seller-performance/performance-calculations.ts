import type {
  AdvertScore,
  FunnelCounts,
  MediaCategory,
  MediaCoverage,
  PriceAssessment,
} from '@vehicles-marketplace/validation';
import { MEDIA_COVERAGE_RECOMMENDED_MINIMUMS } from '@vehicles-marketplace/validation';

export function emptyFunnel(): FunnelCounts {
  return {
    searchImpressions: 0,
    feedImpressions: 0,
    views: 0,
    likes: 0,
    watchlists: 0,
    messages: 0,
    viewingRequests: 0,
  };
}

export function median(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return (
    (sorted[Math.floor((sorted.length - 1) / 2)]! + sorted[Math.floor(sorted.length / 2)]!) / 2
  );
}

export function percentile(value: number, peers: number[]) {
  if (!peers.length) return null;
  const above = peers.filter((peer) => value > peer).length;
  const tied = peers.filter((peer) => value === peer).length;
  return Math.round(((above + tied / 2) / peers.length) * 100);
}

export function scorePhotos({ counts }: MediaCoverage) {
  let complete = 0;
  let recommended = 0;
  for (const [category, minimum] of Object.entries(MEDIA_COVERAGE_RECOMMENDED_MINIMUMS)) {
    complete += Math.min(counts[category as MediaCategory], minimum);
    recommended += minimum;
  }
  return Math.round((complete / recommended) * 100);
}

export const PRICE_SCORES: Record<PriceAssessment['assessment'], number | null> = {
  GREAT_PRICE: 100,
  GOOD_PRICE: 90,
  FAIR_PRICE: 75,
  HIGH_PRICE: 40,
  INSUFFICIENT_DATA: null,
};

export function engagementRates(counts: FunnelCounts) {
  const impressions = counts.searchImpressions + counts.feedImpressions;
  return {
    viewRate: impressions ? counts.views / impressions : null,
    saveRate: counts.views ? (counts.likes + counts.watchlists) / counts.views : null,
  };
}

export function engagementScore(rates: AdvertScore['engagement']) {
  const benchmark = (rate: number | null, peerMedian: number | null) =>
    rate === null || peerMedian === null || (rate === 0 && peerMedian === 0)
      ? null
      : peerMedian === 0
        ? 100
        : Math.min(100, (rate / peerMedian) * 70);

  return averageScore([
    benchmark(rates.viewRate, rates.medianViewRate),
    benchmark(rates.saveRate, rates.medianSaveRate),
  ]);
}

export function averageScore(scores: (number | null)[]) {
  const available = scores.filter((score) => score !== null);
  return available.length
    ? Math.round(available.reduce((sum, score) => sum + score, 0) / available.length)
    : null;
}
