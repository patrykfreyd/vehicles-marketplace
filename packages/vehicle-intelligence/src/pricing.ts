import type { PriceAssessment, PriceSimulationResponse } from '@vehicles-marketplace/validation';

const MIN_COMPARABLES_TO_BAND = 3;

function percentile(sortedPrices: number[], fraction: number) {
  const index = (sortedPrices.length - 1) * fraction;
  const lower = sortedPrices[Math.floor(index)]!;
  const upper = sortedPrices[Math.ceil(index)]!;
  return Math.round(lower + (upper - lower) * (index % 1));
}

export function assessComparablePrices(
  candidatePricePence: number,
  comparables: { pricePence: number; sold: boolean }[],
  comparabilityTier?: PriceAssessment['comparabilityTier'],
): PriceSimulationResponse {
  const basis = { comparableCount: comparables.length, comparabilityTier };
  if (comparables.length < MIN_COMPARABLES_TO_BAND) {
    return {
      assessment: { ...basis, assessment: 'INSUFFICIENT_DATA' },
      recommendedPricePence: null,
    };
  }

  // Each confirmed sale has twice the weight of an asking price. The sample
  // threshold and reported count both use the number of distinct listings.
  const prices = comparables
    .flatMap(({ pricePence, sold }) => (sold ? [pricePence, pricePence] : [pricePence]))
    .sort((a, b) => a - b);
  const marketRangeLowPence = percentile(prices, 0.25);
  const recommendedPricePence = percentile(prices, 0.5);
  const marketRangeHighPence = percentile(prices, 0.75);

  let assessment: PriceAssessment['assessment'] = 'FAIR_PRICE';
  if (candidatePricePence < marketRangeLowPence) assessment = 'GREAT_PRICE';
  else if (candidatePricePence > marketRangeHighPence) assessment = 'HIGH_PRICE';
  else if (candidatePricePence < recommendedPricePence) assessment = 'GOOD_PRICE';

  return {
    assessment: { ...basis, assessment, marketRangeLowPence, marketRangeHighPence },
    recommendedPricePence,
  };
}
