export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;
export const IMPRESSION_DATES = 'listing-impressions:dates';
export const IMPRESSION_KEY_PREFIX = 'listing-impressions:';

export function impressionKey(day: number) {
  return `${IMPRESSION_KEY_PREFIX}${day}`;
}

export function utcDay(timestamp: number) {
  return Math.floor(timestamp / DAY_MS) * DAY_MS;
}

export function utcHour(timestamp: number) {
  return Math.floor(timestamp / HOUR_MS) * HOUR_MS;
}

export function dailyMetricsId(listingId: string, day: number) {
  return `${listingId}:${day}`;
}
