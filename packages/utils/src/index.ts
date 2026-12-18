/**
 * Small cross-app helpers with no framework dependencies. Grows as later
 * plans need genuinely shared, trivial logic — kept deliberately tiny here.
 */
export { createId } from './ids';
export { deriveDisplayNameFromEmail } from './display-name';
export { searchFilterSummary } from './search-filter-summary';
export { isVerifiedSeller, isVerifiedVehicle } from './trust-verification';

/** Exhaustiveness helper for switch/if-else chains over a union type. */
export function assertNever(value: never): never {
  throw new Error(`Unexpected value: ${JSON.stringify(value)}`);
}

/** Type guard for a non-empty string. */
export function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}
export * from './vehicle-detail';
export * from './compare';
export * from './compare-signals';
