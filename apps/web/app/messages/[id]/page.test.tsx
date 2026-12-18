// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ConversationMessage } from '@vehicles-marketplace/validation';
import { afterEach, expect, it, vi } from 'vitest';
import ConversationPage from './page';

const { readThread, sendMessage, showToast } = vi.hoisted(() => ({
  readThread: vi.fn(),
  sendMessage: vi.fn(),
  showToast: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useParams: () => ({ id: 'thread' }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('../../_lib/auth-client', () => ({
  useSession: () => ({ data: { user: { id: 'seller', emailVerified: true } }, isPending: false }),
}));
vi.mock('@vehicles-marketplace/api-client/messaging', async (original) => ({
  ...(await original<typeof import('@vehicles-marketplace/api-client/messaging')>()),
  useConversation: () => ({
    thread: readThread(),
    arrange: vi.fn(),
    send: sendMessage,
    notifyTyping: vi.fn(),
  }),
}));
vi.mock('@vehicles-marketplace/ui-web', async (original) => ({
  ...(await original<typeof import('@vehicles-marketplace/ui-web')>()),
  showToast,
}));

afterEach(cleanup);

it('renders the two structured cards inline and keeps their original rows when their statuses change', () => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  const createdAt = '2026-12-01T10:30:00.000Z';
  const conversation = {
    role: 'seller',
    listingId: 'listing',
    listingTitle: 'Example saloon',
    participantName: 'Buyer',
  };
  const base = {
    conversationId: 'thread',
    senderId: 'buyer',
    createdAt,
    readAt: null,
    attachments: [],
  };
  const offer = {
    id: 'offer',
    conversationId: 'thread',
    buyerId: 'buyer',
    createdAt,
    amountPence: 800_000,
    counterAmountPence: null,
    respondedAt: null,
  };
  const viewingRequest = {
    id: 'viewing',
    conversationId: 'thread',
    buyerId: 'buyer',
    createdAt,
    proposedAt: new Date(Date.now() + 48 * 60 * 60_000).toISOString(),
    confirmedAt: null,
    alternativeAt: null,
    respondedAt: null,
    outcome: null,
  };
  function thread(offerStatus: 'PENDING' | 'ACCEPTED', viewingStatus: 'PENDING' | 'RESCHEDULED') {
    const items: ConversationMessage[] = [
      { ...base, id: 'text', type: 'TEXT', body: 'Hello' },
      {
        ...base,
        id: 'offer-message',
        type: 'OFFER',
        body: 'Offer',
        offer: { ...offer, status: offerStatus },
      },
      {
        ...base,
        id: 'viewing-message',
        type: 'VIEWING_REQUEST',
        body: 'Viewing request',
        viewingRequest: { ...viewingRequest, status: viewingStatus },
      },
    ];
    return { conversation, items };
  }

  readThread.mockReturnValue(thread('PENDING', 'PENDING'));
  const { rerender } = render(<ConversationPage />);
  const section = within(screen.getByRole('region', { name: 'Conversation' }));
  expect(section.getByText('Hello')).toBeTruthy();
  const offerRow = section.getByRole('heading', { name: 'Offer' }).closest('li')!;
  const viewingRow = section.getByRole('heading', { name: 'Viewing request' }).closest('li')!;
  expect(within(offerRow).getByRole('button', { name: 'Counter' })).toBeTruthy();
  expect(within(viewingRow).getByRole('button', { name: 'Suggest another time' })).toBeTruthy();

  readThread.mockReturnValue(thread('ACCEPTED', 'RESCHEDULED'));
  rerender(<ConversationPage />);
  expect(section.getByRole('heading', { name: 'Offer' }).closest('li')).toBe(offerRow);
  expect(section.getByRole('heading', { name: 'Viewing request' }).closest('li')).toBe(viewingRow);
  expect(within(offerRow).getByText('Accepted')).toBeTruthy();
  expect(within(viewingRow).getByText('Awaiting buyer response')).toBeTruthy();
  expect(section.queryAllByRole('button', { name: 'Accept' })).toHaveLength(0);
});

it('shows a safety warning after sending and clears the composer normally', async () => {
  HTMLElement.prototype.scrollIntoView = vi.fn();
  readThread.mockReturnValue({
    conversation: {
      role: 'seller',
      listingId: 'listing',
      listingTitle: 'Example saloon',
      participantName: 'Buyer',
    },
    items: [],
  });
  const warning =
    'For your safety, avoid sharing contact details before verifying the other person.';
  sendMessage.mockResolvedValue(warning);
  render(<ConversationPage />);
  const input = screen.getByRole('textbox', { name: 'Message' }) as HTMLTextAreaElement;
  fireEvent.change(input, { target: { value: 'Call me on 07700 900123' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
  await waitFor(() =>
    expect(showToast).toHaveBeenCalledWith('warning', 'Stay safe', {
      description: warning,
      durationMs: 8000,
    }),
  );
  expect(sendMessage).toHaveBeenCalledWith('Call me on 07700 900123', undefined);
  expect(input.value).toBe('');
});
