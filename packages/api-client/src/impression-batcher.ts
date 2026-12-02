const BATCH_SIZE = 50;

export function createImpressionBatcher(send: (listingIds: string[]) => Promise<unknown>) {
  const seen = new Set<string>();
  const pending = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  function flush() {
    clearTimeout(timer);
    timer = undefined;
    const ids = [...pending];
    pending.clear();
    // An ambiguous network failure may already have been counted.
    if (ids.length) void send(ids).catch(() => {});
  }

  return {
    add(id: string) {
      if (seen.has(id)) return;
      seen.add(id);
      pending.add(id);
      if (pending.size >= BATCH_SIZE) flush();
      else timer ??= setTimeout(flush, 3_000);
    },
    flush,
  };
}
