// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ButtonHTMLAttributes } from 'react';
import type { CompareVehicle } from '@vehicles-marketplace/validation';
import { subscribeCompare } from '@vehicles-marketplace/utils';
import { CompareExperience } from './compare-experience';
import { CompareLink, CompareProvider, CompareToggle } from './compare-selection';

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock('../_lib/api-client', () => ({ apiClient: { GET: get, POST: post } }));
vi.mock('../_lib/auth-client', () => ({ useSession: () => ({ data: null, isPending: false }) }));
vi.mock('@vehicles-marketplace/ui-web', () => ({
  Button: ({
    variant: _variant,
    loading: _loading,
    size: _size,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: string;
    loading?: boolean;
    size?: string;
  }) => <button {...props} />,
}));

const car: CompareVehicle = {
  listingId: 'a',
  title: 'Estate',
  thumbnailUrl: null,
  pricePence: 1_000_000,
  mileageMiles: 12_000,
  firstRegisteredAt: '2024-01-01',
  ownersCount: 1,
  specification: {
    engineCapacityCc: null,
    bodyStyle: 'ESTATE',
    fuel: 'PETROL',
    transmissions: [],
    drivetrain: null,
    doors: 5,
    seats: 5,
    powerBhp: 250,
    torqueNm: null,
    zeroToSixtyTwoSeconds: 5.2,
    topSpeedMph: null,
    combinedMpg: 42,
    insuranceGroup: null,
    bootCapacityLitres: null,
    lengthMm: null,
    widthMm: null,
    heightMm: null,
  },
  equipment: [
    { id: 'heated-seats', name: 'Heated seats', category: 'Comfort', source: 'SELLER_DECLARED' },
  ],
  history: {
    serviceHistoryType: null,
    mainDealerHistory: null,
    serviceRecordsAvailable: null,
    accidentDeclared: false,
    writeOffCategory: null,
    imported: false,
    modificationCount: 0,
    motStatus: null,
    motExpiryDate: null,
  },
  taxStatus: null,
  annualTaxPence: null,
  priceAssessment: null,
  seller: { displayName: 'Private seller', type: 'PRIVATE' },
  locationPostcodeArea: null,
  distanceMiles: null,
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.history.replaceState(null, '', '/');
});

describe('web comparison', () => {
  it('restores the same table from a shared URL and emits selection and view signals', async () => {
    get.mockResolvedValue({
      data: {
        vehicles: [
          car,
          {
            ...car,
            listingId: 'b',
            title: 'Hatchback',
            mileageMiles: 30_000,
            equipment: [],
            specification: { ...car.specification, zeroToSixtyTwoSeconds: 9.1 },
          },
        ],
      },
      response: { ok: true },
    });
    const signals = vi.fn();
    const unsubscribe = subscribeCompare(signals);
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    try {
      const selection = render(
        <>
          <CompareToggle listingId="a" />
          <CompareToggle listingId="b" />
          <CompareLink />
        </>,
        { wrapper: CompareProvider },
      );
      for (const toggle of screen.getAllByRole('button', { name: 'Add to compare' }))
        fireEvent.click(toggle);
      const href = screen.getByRole('link', { name: 'Compare cars (2)' }).getAttribute('href');
      expect(href).toBe('/compare?ids=a,b');
      expect(signals.mock.calls.map(([signal]) => signal)).toEqual([
        { type: 'COMPARE_ADD', listingId: 'a' },
        { type: 'COMPARE_ADD', listingId: 'b' },
      ]);
      window.history.replaceState(null, '', href);
      selection.rerender(<CompareExperience />);
      const comparison = await screen.findByRole('table');
      expect(comparison.textContent).toContain('Best performance');
      expect(comparison.textContent).toContain('Heated seats');
      expect(comparison.textContent).toContain('✓ Recorded');
      expect(comparison.textContent).toContain('– Not recorded');
      expect(get).toHaveBeenLastCalledWith(
        '/api/v1/compare',
        expect.objectContaining({ params: { query: { listingIds: 'a,b' } } }),
      );
      expect(signals).toHaveBeenLastCalledWith({ type: 'COMPARE_VIEW', listingIds: ['a', 'b'] });

      fireEvent.click(screen.getByRole('button', { name: 'Share comparison' }));
      await waitFor(() => expect(writeText).toHaveBeenCalledWith(window.location.href));
      const shared = await screen.findByText('Comparison link copied.');
      expect(shared.getAttribute('role')).toBe('status');
      const table = comparison.textContent;
      selection.unmount();
      render(<CompareExperience />, { wrapper: CompareProvider });
      expect((await screen.findByRole('table')).textContent).toBe(table);
      fireEvent.click(screen.getByRole('button', { name: 'Remove Estate from comparison' }));
      expect(window.location.search).toBe('?ids=b');
      expect(post).not.toHaveBeenCalled();
    } finally {
      unsubscribe();
      Reflect.deleteProperty(navigator, 'clipboard');
    }
  });
});
