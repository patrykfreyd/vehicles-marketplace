// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { MarketplaceNotification } from '@vehicles-marketplace/validation';
import { afterEach, expect, it, vi } from 'vitest';
import NotificationsPage from './page';

const { get, patch, push } = vi.hoisted(() => ({
  get: vi.fn(),
  patch: vi.fn(),
  push: vi.fn(),
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('../_lib/api-client', () => ({ apiClient: { GET: get, PATCH: patch } }));
vi.mock('../_lib/auth-client', () => ({
  useSession: () => ({ data: { user: { id: 'test-buyer' } }, isPending: false }),
}));

afterEach(cleanup);

it('marks the opened notification as read and takes the buyer to the listing', async () => {
  const item: MarketplaceNotification = {
    id: 'test-notification',
    type: 'PRICE_REDUCTION',
    title: 'Watchlist price drop',
    body: 'A car you watch dropped to £8,000.',
    payload: { listingId: 'test-listing' },
    readAt: null,
    createdAt: '2026-01-01T12:00:00.000Z',
  };
  get.mockResolvedValue({ data: { items: [item], unreadCount: 1 } });
  patch.mockResolvedValue({ data: { unreadCount: 0 } });

  render(<NotificationsPage />);
  expect(await screen.findByText('1 unread')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /watchlist price drop/i }));

  expect(await screen.findByText('0 unread')).toBeTruthy();
  expect(patch).toHaveBeenCalledWith('/api/v1/notifications/{id}/read', {
    params: { path: { id: item.id } },
  });
  expect(push).toHaveBeenCalledWith('/listings/test-listing');
});
