import type { ListingStatus } from '@vehicles-marketplace/db';

const ALLOWED_TRANSITIONS: Record<ListingStatus, readonly string[]> = {
  DRAFT: ['LIVE', 'ARCHIVED'],
  LIVE: ['PAUSED', 'RESERVED', 'SOLD', 'ARCHIVED'],
  PAUSED: ['LIVE', 'RESERVED', 'ARCHIVED'],
  RESERVED: ['LIVE', 'SOLD', 'ARCHIVED'],
  SOLD: [],
  ARCHIVED: [],
  SUSPENDED: [],
};

export function canTransitionListing(current: ListingStatus, target: string) {
  return ALLOWED_TRANSITIONS[current].includes(target);
}
