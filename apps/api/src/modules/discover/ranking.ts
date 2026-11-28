/** Recency order with derivative diversity. If mixed inventory runs out of
 * separators, leave the surplus for Latest instead of repeating adjacent cars.
 */
export function diversify<T extends { derivativeId: string }>(candidates: T[]): T[] {
  const remaining = [...candidates];
  const result: T[] = [];
  const mixed = new Set(candidates.map((item) => item.derivativeId)).size > 1;
  while (remaining.length) {
    const previous = result.at(-1)?.derivativeId;
    const counts = new Map<string, number>();
    for (const item of remaining)
      counts.set(item.derivativeId, (counts.get(item.derivativeId) ?? 0) + 1);
    // Preserve enough separators for a dominant derivative, even when it is less recent.
    const dominant = [...counts].find(([, count]) => count > remaining.length / 2)?.[0];
    const different = remaining.findIndex(
      (item) =>
        item.derivativeId !== previous &&
        (!dominant || dominant === previous || item.derivativeId === dominant),
    );
    if (different < 0 && mixed) break;
    result.push(remaining.splice(Math.max(0, different), 1)[0]!);
  }
  return result;
}
