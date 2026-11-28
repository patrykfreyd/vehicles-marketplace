export type CompareSignal =
  { type: 'COMPARE_ADD'; listingId: string } | { type: 'COMPARE_VIEW'; listingIds: string[] };

// Plan 27 owns ingestion. Views only notify current client-side subscribers.
const listeners = new Set<(event: CompareSignal) => void>();
export function subscribeCompare(listener: (event: CompareSignal) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function signalCompare(event: CompareSignal) {
  listeners.forEach((listener) => listener(event));
}
