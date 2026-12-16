/** Recency order with derivative diversity. If mixed inventory runs out of
 * separators, leave the surplus for Latest instead of repeating adjacent cars.
 */
export function diversify<T extends { derivativeId: string }>(
  candidates: T[],
  priority?: (item: T, position: number) => number,
): T[] {
  const remaining = [...candidates];
  const result: T[] = [];
  const mixed = new Set(candidates.map((item) => item.derivativeId)).size > 1;
  while (remaining.length) {
    const previous = result.at(-1)?.derivativeId;
    // The recency feed preserves separators for the largest possible mixed
    // snapshot. Personalized pages can spend those separators on closer matches.
    let dominant: string | undefined;
    if (!priority) {
      const counts = new Map<string, number>();
      for (const item of remaining)
        counts.set(item.derivativeId, (counts.get(item.derivativeId) ?? 0) + 1);
      dominant = [...counts].find(([, count]) => count > remaining.length / 2)?.[0];
    }
    let next = -1;
    let best = Infinity;
    for (const [index, item] of remaining.entries()) {
      if (
        mixed &&
        (item.derivativeId === previous ||
          (dominant && dominant !== previous && item.derivativeId !== dominant))
      )
        continue;
      const rank = priority?.(item, result.length + 1) ?? index;
      if (rank >= best) continue;
      next = index;
      best = rank;
      if (!priority) break;
    }
    if (next < 0) break;
    result.push(remaining.splice(next, 1)[0]!);
  }
  return result;
}
