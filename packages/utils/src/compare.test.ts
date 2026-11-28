import { describe, expect, it } from 'vitest';
import {
  comparisonIds,
  MOBILE_COMPARE_LIMIT,
  WEB_COMPARE_LIMIT,
} from '@vehicles-marketplace/validation';
import { toggleComparison } from './compare';

describe('comparison selection', () => {
  it('enforces the three-car mobile cap and allows removal when full', () => {
    let ids = ['a', 'b'];
    ids = toggleComparison(ids, 'c', MOBILE_COMPARE_LIMIT);
    expect(ids).toEqual(['a', 'b', 'c']);
    expect(toggleComparison(ids, 'd', MOBILE_COMPARE_LIMIT)).toBe(ids);
    ids = toggleComparison(ids, 'a', MOBILE_COMPARE_LIMIT);
    expect(toggleComparison(ids, 'd', MOBILE_COMPARE_LIMIT)).toEqual(['b', 'c', 'd']);
  });

  it('keeps the first five distinct valid IDs on shared links in the same order', () => {
    expect(comparisonIds('b,b,a,*invalid*,c,foo-bar,e,f')).toEqual(['b', 'a', 'c', 'foo-bar', 'e']);
    const ids = ['a', 'b', 'c', 'd', 'e'];
    expect(toggleComparison(ids, 'f', WEB_COMPARE_LIMIT)).toBe(ids);
  });
});
