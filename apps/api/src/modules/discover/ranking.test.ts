import { describe, expect, it } from 'vitest';
import { diversify } from './ranking';

describe('For You ranking', () => {
  it('never appends a repetitive tail when mixed candidates are heavily imbalanced', () => {
    const ranked = diversify('AAAAAB'.split('').map((derivativeId, id) => ({ id, derivativeId })));
    expect(ranked.map((r) => r.derivativeId)).toEqual(['A', 'B', 'A']);
  });
  it.each(['AABBCC', 'AABBB', 'ABBCCC', 'ABC', 'AABBCC'.repeat(40)])(
    'avoids consecutive derivatives across page boundaries: %s',
    (sequence) => {
      const input = [...sequence].map((derivativeId, id) => ({ id, derivativeId }));
      const ranked = diversify(input);
      expect(new Set(ranked.map((v) => v.id)).size).toBe(input.length);
      expect(ranked.every((v, i) => !i || ranked[i - 1]!.derivativeId !== v.derivativeId)).toBe(
        true,
      );
      expect(input.map((v) => v.derivativeId).join('')).toBe(sequence);
    },
  );
  it('retains recency among feasible choices, handles empty/single-derivative inventory without losing cars', () => {
    expect(diversify([])).toEqual([]);
    expect(diversify([{ derivativeId: 'A' }, { derivativeId: 'A' }])).toHaveLength(2);
    const ranked = diversify('AABC'.split('').map((derivativeId, id) => ({ id, derivativeId })));
    expect(ranked.map((r) => r.id)).toEqual([0, 2, 1, 3]);
  });
});
