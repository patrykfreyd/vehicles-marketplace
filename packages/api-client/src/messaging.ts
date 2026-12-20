import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type {
  ConversationClientEvents,
  ConversationMessage,
  ConversationServerEvents,
  ConversationSummary,
  MessagesRead,
} from '@vehicles-marketplace/validation';
import type { createApiClient } from './index';
import { submitArrangement, type ArrangementCommand } from './arrangements';

export * from './arrangements';

type ApiClient = ReturnType<typeof createApiClient>;
type ChatSocket = Socket<ConversationServerEvents, ConversationClientEvents>;
type ChatConnection = {
  apiUrl: string;
  headers?: () => Record<string, string> | Promise<Record<string, string>>;
};
type Thread = {
  conversation: ConversationSummary;
  items: ConversationMessage[];
  nextCursor?: string;
};

function messageError(error: unknown, fallback: string) {
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string')
    return new Error(error.message);
  return new Error(fallback);
}

export async function startConversation(api: ApiClient, listingId: string) {
  const result = await api.POST('/api/v1/conversations', { body: { listingId } });
  if (!result.data) throw messageError(result.error, 'Unable to open the conversation.');
  return result.data;
}

export function messageAttachmentUrl(apiUrl: string, id: string, attachmentId: string) {
  return `${apiUrl.replace(/\/$/, '')}/api/v1/conversations/${encodeURIComponent(id)}/attachments/${encodeURIComponent(attachmentId)}`;
}

export function useConversationInbox(api: ApiClient, active: boolean) {
  const [items, setItems] = useState<ConversationSummary[]>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const refresh = async () => {
      try {
        const { data } = await api.GET('/api/v1/conversations', { signal: controller.signal });
        if (!data) throw new Error();
        if (!controller.signal.aborted) {
          setItems(data);
          setError('');
        }
      } catch {
        if (!controller.signal.aborted) setError('Unable to load your conversations.');
      }
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 15_000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [active, api, attempt]);
  return { items, error, retry: () => setAttempt((value) => value + 1) };
}

function mergeMessages(
  previous: ConversationMessage[],
  incoming: ConversationMessage[],
  updates: Iterable<ConversationMessage> = [],
) {
  const byId = new Map(previous.map((message) => [message.id, message]));
  function store(message: ConversationMessage) {
    const existing = byId.get(message.id);
    const newest = (existing?.revision ?? 0) > (message.revision ?? 0) ? existing! : message;
    byId.set(message.id, {
      ...newest,
      readAt: message.readAt ?? existing?.readAt ?? null,
    });
  }
  for (const message of incoming) store(message);
  for (const message of updates) if (byId.has(message.id)) store(message);
  return Array.from(byId.values()).sort(
    (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
  );
}

export function useConversation(
  api: ApiClient,
  connection: ChatConnection,
  id: string,
  userId: string,
  active: boolean,
) {
  const [thread, setThread] = useState<Thread>();
  const [error, setError] = useState('');
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [typing, setTyping] = useState(false);
  const [connected, setConnected] = useState(false);
  const [headers, setHeaders] = useState<Record<string, string>>();
  const [attempt, setAttempt] = useState(0);
  const socket = useRef<ChatSocket | undefined>(undefined);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const reads = useRef(new Map<string, string>());
  const updates = useRef(new Map<string, ConversationMessage>());
  const oldestLoaded = useRef<string | undefined>(undefined);
  const historyVersion = useRef(0);

  const oldest = thread?.items[0]?.id;
  useEffect(() => {
    oldestLoaded.current = oldest;
  }, [oldest]);

  function rememberUpdate(message: ConversationMessage) {
    const previous = updates.current.get(message.id);
    if ((message.revision ?? 0) >= (previous?.revision ?? 0))
      updates.current.set(message.id, message);
  }

  function clearTyping() {
    clearTimeout(typingTimer.current);
    setTyping(false);
  }

  function applyReceipt({ messageIds, readAt }: MessagesRead) {
    for (const messageId of messageIds) reads.current.set(messageId, readAt);
    setThread(
      (previous) =>
        previous && {
          ...previous,
          items: previous.items.map((message) => {
            const recorded = reads.current.get(message.id);
            return recorded && !message.readAt ? { ...message, readAt: recorded } : message;
          }),
        },
    );
  }

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    let pending: ConversationMessage[] = [];
    let refreshing = false;

    const refresh = async () => {
      const version = ++historyVersion.current;
      refreshing = true;
      pending = [];
      try {
        const { data, error: failure } = await api.GET('/api/v1/conversations/{id}/messages', {
          params: { path: { id } },
          signal: controller.signal,
        });
        if (!data) throw messageError(failure, 'Unable to load the conversation.');
        const target = oldestLoaded.current;
        const refreshed = [...data.items];
        let nextCursor = data.nextCursor;
        // Reconnects can miss changes to a card on an already loaded older page.
        while (target && nextCursor && !refreshed.some((message) => message.id === target)) {
          const { data: page } = await api.GET('/api/v1/conversations/{id}/messages', {
            params: { path: { id }, query: { before: nextCursor } },
            signal: controller.signal,
          });
          if (!page) break;
          refreshed.push(...page.items);
          nextCursor = page.nextCursor;
        }
        if (controller.signal.aborted || historyVersion.current !== version) return;
        const arrivedWhileLoading = pending;
        setThread((previous) => {
          const overlaps = previous?.items.some((old) =>
            refreshed.some((item) => item.id === old.id),
          );
          const previousItems = overlaps ? (previous?.items ?? []) : [];
          const items = mergeMessages(
            previousItems,
            [...refreshed, ...arrivedWhileLoading],
            updates.current.values(),
          );
          return {
            conversation: data.conversation,
            items: items.map((item) => ({
              ...item,
              readAt: item.readAt ?? reads.current.get(item.id) ?? null,
            })),
            nextCursor: nextCursor ?? undefined,
          };
        });
        setError('');
      } catch (failure) {
        if (!controller.signal.aborted && historyVersion.current === version)
          setError(messageError(failure, 'Unable to load the conversation.').message);
      } finally {
        if (historyVersion.current === version) refreshing = false;
      }
    };
    void refresh();
    const poll = setInterval(() => {
      if (!socket.current?.connected && !refreshing) void refresh();
    }, 15_000);
    void Promise.resolve()
      .then(() => connection.headers?.())
      .then((extraHeaders) => {
        if (controller.signal.aborted) return;
        setHeaders(extraHeaders);
        const live: ChatSocket = io(`${connection.apiUrl.replace(/\/$/, '')}/conversations`, {
          transports: ['websocket'],
          withCredentials: true,
          extraHeaders,
          query: { conversationId: id },
        });
        socket.current = live;
        live.on('connect', () => {
          setConnected(true);
          void refresh();
        });
        live.on('disconnect', (reason) => {
          setConnected(false);
          clearTyping();
          if (reason === 'io server disconnect') live.connect();
        });
        live.on('message:new', (message) => {
          if (refreshing) pending.push(message);
          if (message.senderId !== userId) clearTyping();
          setThread(
            (previous) =>
              previous && {
                ...previous,
                items: mergeMessages(previous.items, [message], updates.current.values()),
              },
          );
        });
        live.on('message:updated', (message) => {
          rememberUpdate(message);
          setThread(
            (previous) =>
              previous && {
                ...previous,
                items: mergeMessages(previous.items, [], [message]),
              },
          );
        });
        live.on('message:read', applyReceipt);
        live.on('typing', () => {
          clearTimeout(typingTimer.current);
          setTyping(true);
          typingTimer.current = setTimeout(() => setTyping(false), 3000);
        });
      })
      .catch(() => {});
    return () => {
      controller.abort();
      clearInterval(poll);
      clearTimeout(typingTimer.current);
      socket.current?.removeAllListeners().disconnect();
      socket.current = undefined;
      setConnected(false);
      setTyping(false);
    };
  }, [active, api, attempt, connection, id, userId]);

  const through = thread?.items.some(
    (message) =>
      (thread.conversation.role === 'seller'
        ? message.senderId === thread.conversation.participantId
        : message.senderId !== userId) && !message.readAt,
  )
    ? thread.items.at(-1)?.id
    : undefined;
  useEffect(() => {
    if (!active || !through) return;
    const controller = new AbortController();
    void api
      .POST('/api/v1/conversations/{id}/read', {
        params: { path: { id } },
        body: { through },
        signal: controller.signal,
      })
      .then(({ data }) => {
        if (data && !controller.signal.aborted) applyReceipt(data);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [active, api, connected, id, through]);

  async function loadOlder() {
    if (!thread?.nextCursor || loadingOlder) return;
    setLoadingOlder(true);
    const version = historyVersion.current;
    try {
      const { data, error: failure } = await api.GET('/api/v1/conversations/{id}/messages', {
        params: { path: { id }, query: { before: thread.nextCursor } },
      });
      if (!data) throw messageError(failure, 'Unable to load older messages.');
      if (historyVersion.current === version) {
        setThread(
          (previous) =>
            previous && {
              ...previous,
              items: mergeMessages(previous.items, data.items, updates.current.values()),
              nextCursor: data.nextCursor,
            },
        );
        setError('');
      }
    } catch {
      setError('Unable to load older messages.');
    } finally {
      setLoadingOlder(false);
    }
  }

  async function send(body: string, photo?: FormData) {
    const { data, error: failure } = await api.POST('/api/v1/conversations/{id}/messages', {
      params: { path: { id } },
      body: { body },
      ...(photo ? { bodySerializer: () => photo } : {}),
    });
    if (!data) throw messageError(failure, 'Unable to send your message. Try again.');
    const { safetyWarning, ...message } = data;
    setThread(
      (previous) => previous && { ...previous, items: mergeMessages(previous.items, [message]) },
    );
    return safetyWarning;
  }

  async function draft() {
    const { data, error: failure } = await api.POST('/api/v1/conversations/{id}/draft-reply', {
      params: { path: { id } },
    });
    if (!data) throw messageError(failure, 'Unable to draft a reply.');
    return data.suggestedReply;
  }

  async function arrange(command: ArrangementCommand) {
    const { message, insert, updated } = await submitArrangement(api, command);
    const changes = insert ? updated : [message];
    changes.forEach(rememberUpdate);
    setThread(
      (previous) =>
        previous && {
          ...previous,
          items: mergeMessages(previous.items, insert ? [message] : [], updates.current.values()),
        },
    );
  }

  return {
    thread,
    error,
    loadingOlder,
    typing: active && typing,
    headers,
    loadOlder,
    send,
    draft,
    arrange,
    notifyTyping: () => socket.current?.volatile.emit('typing'),
    retry: () => setAttempt((value) => value + 1),
  };
}
