// @vitest-environment jsdom

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SearchRequestSchema } from '@vehicles-marketplace/validation';
import { ResearchInventory } from './research-inventory';

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../../_lib/api-client', () => ({ apiClient: { GET: get, POST: post } }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('runs the standard search for the scoped derivative and loads its asking-price statistics', async () => {
  post.mockResolvedValue({
    data: { items: [], page: 1, pageSize: 20, total: 0, totalPages: 1, searchId: 'srch_fixture' },
    response: new Response(),
  });
  get.mockResolvedValue({
    data: { count: 3, minPence: 4_000_000, medianPence: 5_000_000, maxPence: 6_500_000 },
    response: new Response(),
  });
  const id = 'bmw-m4-g82-competition-xdrive';
  const filters = SearchRequestSchema.parse({ derivativeIds: [id] });
  render(<ResearchInventory filters={filters} derivativeId={id} />);

  expect(await screen.findByText('There are no matching listings.')).toBeTruthy();
  expect(await screen.findByText('£50,000')).toBeTruthy();
  expect(post).toHaveBeenCalledWith('/api/v1/search', {
    body: filters,
    signal: expect.any(AbortSignal),
  });
  expect(get).toHaveBeenCalledWith('/api/v1/research/market-prices/{id}', {
    params: { path: { id } },
    signal: expect.any(AbortSignal),
  });
});
