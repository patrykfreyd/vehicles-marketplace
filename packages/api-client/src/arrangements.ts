import { useEffect, useRef, useState } from 'react';
import {
  OfferAmountSchema,
  VIEWING_FOLLOWUP_DELAY_MS,
  type ConversationRole,
  type Offer,
  type ViewingEntry,
  type ViewingOutcome,
  type ViewingRequest,
} from '@vehicles-marketplace/validation';
import type { createApiClient } from './index';

type ApiClient = ReturnType<typeof createApiClient>;
export type ArrangementAction = {
  label: string;
  submit: (value: string) => ArrangementCommand;
  input?: 'price' | 'time';
  confirmation?: string;
  destructive?: boolean;
};

export type ArrangementCommand =
  | { type: 'offer'; id: string; amountPence: number }
  | { type: 'offer-counter'; id: string; counterAmountPence: number }
  | { type: 'offer-response'; id: string; action: 'accept' | 'decline' | 'accept-counter' }
  | { type: 'viewing'; id: string; proposedAt: string }
  | { type: 'viewing-alternative'; id: string; alternativeAt: string }
  | { type: 'viewing-response'; id: string; action: 'accept' | 'decline' | 'accept-alternative' }
  | { type: 'viewing-outcome'; id: string; outcome: ViewingOutcome };

export function arrangementError(error: unknown, fallback: string) {
  return error &&
    typeof error === 'object' &&
    'message' in error &&
    typeof error.message === 'string'
    ? new Error(error.message)
    : new Error(fallback);
}

export async function submitArrangement(api: ApiClient, command: ArrangementCommand) {
  const { id } = command;
  const params = { path: { id } };
  const fallback = 'Unable to save. Try again.';
  switch (command.type) {
    case 'offer': {
      const { data, error } = await api.POST('/api/v1/conversations/{id}/offers', {
        params,
        body: { amountPence: command.amountPence },
      });
      if (!data) throw arrangementError(error, fallback);
      return { message: data.message, updated: data.withdrawn, insert: true };
    }
    case 'viewing': {
      const { data, error } = await api.POST('/api/v1/conversations/{id}/viewing-requests', {
        params,
        body: { proposedAt: command.proposedAt },
      });
      if (!data) throw arrangementError(error, fallback);
      return { message: data, updated: [], insert: true };
    }
    default: {
      const { data, error } = await respond(api, command);
      if (!data) throw arrangementError(error, fallback);
      return { message: data, updated: [], insert: false };
    }
  }
}

function respond(
  api: ApiClient,
  command: Exclude<ArrangementCommand, { type: 'offer' | 'viewing' }>,
) {
  const params = { path: { id: command.id } };
  switch (command.type) {
    case 'offer-response':
      return api.POST(`/api/v1/offers/{id}/${command.action}`, { params });
    case 'offer-counter':
      return api.POST('/api/v1/offers/{id}/counter', {
        params,
        body: { counterAmountPence: command.counterAmountPence },
      });
    case 'viewing-response':
      return api.POST(`/api/v1/viewing-requests/{id}/${command.action}`, { params });
    case 'viewing-alternative':
      return api.POST('/api/v1/viewing-requests/{id}/suggest-alternative', {
        params,
        body: { alternativeAt: command.alternativeAt },
      });
    case 'viewing-outcome':
      return api.POST('/api/v1/viewing-requests/{id}/outcome', {
        params,
        body: { outcome: command.outcome },
      });
  }
}

function parsePrice(value: string) {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value.trim());
  const amount = match ? Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0')) : NaN;
  if (!OfferAmountSchema.safeParse(amount).success)
    throw new Error('Enter a valid amount in pounds and pence.');
  return amount;
}

export function localDateTime(date: Date) {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${String(date.getFullYear()).padStart(4, '0')}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function parseTime(value: string) {
  const date = new Date(value);
  if (
    !Number.isFinite(date.getTime()) ||
    localDateTime(date) !== value ||
    date.getTime() <= Date.now()
  ) {
    throw new Error('Choose a valid viewing time in the future.');
  }
  return date.toISOString();
}

const gbp = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' });
const formatPrice = (amount: number) => gbp.format(amount / 100);
export const formatViewingTime = (value: string) =>
  new Date(value).toLocaleString('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
export const viewingTime = (viewing: ViewingRequest) =>
  viewing.confirmedAt ?? viewing.alternativeAt ?? viewing.proposedAt;

export function createArrangementActions(id: string): ArrangementAction[] {
  return [
    {
      label: 'Make an offer',
      input: 'price',
      submit: (value) => ({ type: 'offer', id, amountPence: parsePrice(value) }),
    },
    {
      label: 'Request a viewing',
      input: 'time',
      submit: (value) => ({ type: 'viewing', id, proposedAt: parseTime(value) }),
    },
  ];
}

const offerStatus = {
  PENDING: 'Awaiting seller response',
  COUNTERED: 'Counteroffer awaiting buyer response',
  ACCEPTED: 'Accepted',
  DECLINED: 'Declined',
  WITHDRAWN: 'Withdrawn',
};

const outcomeLabels: Record<ViewingOutcome, string> = {
  VIEWED: 'Viewed',
  NO_SHOW: 'Did not take place',
  CANCELLED: 'Cancelled',
};

export function describeOffer(offer: Offer, role: ConversationRole) {
  const id = offer.id;
  const actions: ArrangementAction[] = [];
  if (role === 'seller' && offer.status === 'PENDING')
    actions.push(
      {
        label: 'Accept',
        confirmation: `Accept the ${formatPrice(offer.amountPence)} offer and reserve the vehicle?`,
        submit: () => ({ type: 'offer-response', id, action: 'accept' }),
      },
      {
        label: 'Decline',
        confirmation: 'Decline this offer?',
        destructive: true,
        submit: () => ({ type: 'offer-response', id, action: 'decline' }),
      },
      {
        label: 'Counter',
        input: 'price',
        submit: (value) => ({ type: 'offer-counter', id, counterAmountPence: parsePrice(value) }),
      },
    );
  if (role === 'buyer' && offer.status === 'COUNTERED' && offer.counterAmountPence !== null)
    actions.push({
      label: 'Accept counteroffer',
      confirmation: `Accept the ${formatPrice(offer.counterAmountPence)} counteroffer and reserve the vehicle?`,
      submit: () => ({ type: 'offer-response', id, action: 'accept-counter' }),
    });
  const amounts = [`Offered ${formatPrice(offer.amountPence)}`];
  if (offer.counterAmountPence !== null)
    amounts.push(`Counteroffer ${formatPrice(offer.counterAmountPence)}`);
  return { title: 'Offer', lines: [...amounts, offerStatus[offer.status]], actions };
}

export function describeViewing(viewing: ViewingRequest, role: ConversationRole, now: number) {
  const { id, proposedAt, alternativeAt, confirmedAt, status, outcome } = viewing;
  const actions: ArrangementAction[] = [];
  const scheduledTime = viewingTime(viewing);
  const expired = Date.parse(scheduledTime) <= now;
  const lines = [`Proposed ${formatViewingTime(proposedAt)}`];
  if (alternativeAt) lines.push(`Suggested ${formatViewingTime(alternativeAt)}`);
  if (confirmedAt) lines.push(`Confirmed ${formatViewingTime(confirmedAt)}`);
  if (status === 'DECLINED') lines.push('Declined');
  if (status === 'PENDING' || status === 'RESCHEDULED') {
    lines.push(
      expired
        ? 'Proposed time has passed'
        : status === 'PENDING'
          ? 'Awaiting seller response'
          : 'Awaiting buyer response',
    );
  }
  if (role === 'seller' && status === 'PENDING') {
    if (!expired)
      actions.push({
        label: 'Accept',
        confirmation: `Confirm the viewing for ${formatViewingTime(proposedAt)}?`,
        submit: () => ({ type: 'viewing-response', id, action: 'accept' }),
      });
    actions.push(
      {
        label: 'Decline',
        confirmation: 'Decline this viewing request?',
        destructive: true,
        submit: () => ({ type: 'viewing-response', id, action: 'decline' }),
      },
      {
        label: 'Suggest another time',
        input: 'time',
        submit: (value) => ({ type: 'viewing-alternative', id, alternativeAt: parseTime(value) }),
      },
    );
  }
  if (role === 'buyer' && status === 'RESCHEDULED' && alternativeAt && !expired)
    actions.push({
      label: 'Accept suggested time',
      confirmation: `Confirm the viewing for ${formatViewingTime(alternativeAt)}?`,
      submit: () => ({ type: 'viewing-response', id, action: 'accept-alternative' }),
    });
  if (outcome) lines.push(outcomeLabels[outcome]);
  if (
    role === 'buyer' &&
    confirmedAt &&
    !outcome &&
    now >= Date.parse(confirmedAt) + VIEWING_FOLLOWUP_DELAY_MS
  ) {
    lines.push('Did you view this vehicle?');
    for (const [value, label] of Object.entries(outcomeLabels) as [ViewingOutcome, string][]) {
      actions.push({ label, submit: () => ({ type: 'viewing-outcome', id, outcome: value }) });
    }
  }
  return { title: 'Viewing request', lines, actions };
}

export type ArrangementCard = ReturnType<typeof describeOffer>;

export function useArrangementDeadline(viewing: ViewingRequest) {
  const deadline =
    Date.parse(viewingTime(viewing)) + (viewing.confirmedAt ? VIEWING_FOLLOWUP_DELAY_MS : 0);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function update() {
      const current = Date.now();
      setNow(current);
      if (current < deadline)
        timer = setTimeout(update, Math.min(deadline - current, 24 * 60 * 60_000));
    }
    update();
    return () => clearTimeout(timer);
  }, [deadline]);
  return now;
}

export function useArrangementActions(
  onSubmit: (command: ArrangementCommand) => Promise<unknown>,
  initial?: ArrangementAction,
) {
  const [selected, setSelected] = useState(initial);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);

  async function run(action: ArrangementAction) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      await onSubmit(action.submit(value));
      setSelected(undefined);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Unable to save. Try again.');
      if (!action.input) setSelected(undefined);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  function choose(action: ArrangementAction) {
    setError('');
    if (action.input || action.confirmation) {
      setValue('');
      setSelected(action);
    } else void run(action);
  }

  return {
    selected,
    value,
    setValue,
    busy,
    error,
    choose,
    close: () => {
      if (inFlight.current) return;
      setSelected(undefined);
      setError('');
    },
    submit: () => {
      if (selected) void run(selected);
    },
  };
}

export function useViewings(api: ApiClient, role: ConversationRole, active: boolean) {
  const [items, setItems] = useState<ViewingEntry[]>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const version = useRef(0);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const load = async () => {
      const request = ++version.current;
      try {
        const { data, error: failure } = await api.GET('/api/v1/viewings', {
          params: { query: { role } },
          signal: controller.signal,
        });
        if (!data) throw arrangementError(failure, 'Unable to load viewings.');
        if (!controller.signal.aborted && request === version.current) {
          setItems(data);
          setError('');
        }
      } catch (failure) {
        if (!controller.signal.aborted && request === version.current)
          setError(arrangementError(failure, 'Unable to load viewings.').message);
      }
    };
    void load();
    const timer = setInterval(() => void load(), 15_000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [active, api, role, attempt]);

  return {
    items,
    error,
    retry: () => setAttempt((value) => value + 1),
    submit: async (command: ArrangementCommand) => {
      const { message } = await submitArrangement(api, command);
      const viewing = message.viewingRequest;
      if (viewing) {
        version.current++;
        setItems((previous) =>
          previous?.map((item) => (item.viewing.id === viewing.id ? { ...item, viewing } : item)),
        );
      }
    },
  };
}

export function groupViewings(items: ViewingEntry[], selectedId?: string) {
  const groups = new Map<string, ViewingEntry[]>();
  const byTime = [...items].sort((a, b) =>
    viewingTime(a.viewing).localeCompare(viewingTime(b.viewing)),
  );
  for (const item of byTime) {
    const day =
      item.viewing.id === selectedId
        ? 'Selected viewing'
        : new Date(viewingTime(item.viewing)).toLocaleDateString('en-GB', { dateStyle: 'full' });
    const group = groups.get(day);
    if (group) group.push(item);
    else groups.set(day, [item]);
  }
  const selected = groups.get('Selected viewing');
  groups.delete('Selected viewing');
  return selected ? [['Selected viewing', selected] as const, ...groups] : [...groups];
}
