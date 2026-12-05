import { useEffect, useRef, useState } from 'react';
import { ApiError, isPending, requestCommand } from './api';
import type {
  ActiveGate,
  CommandIntent,
  CommandRequest,
  CommandResult,
} from './api';

type Entry = {
  request: CommandRequest;
  // Display context only; closing uses the existing single-pulse command.
  closing?: boolean;
  command?: CommandResult;
  phase: 'sending' | 'polling' | 'checking' | 'uncertain' | 'complete';
  error?: string;
  authError?: number;
};

function restore(
  storageKey: string,
  userId: string | undefined,
  intent: CommandIntent,
  gate: ActiveGate | null | undefined,
): Entry | null {
  try {
    const stored: unknown = JSON.parse(
      sessionStorage.getItem(storageKey) ?? 'null',
    );
    if (!stored || typeof stored !== 'object' || !('request' in stored))
      return null;
    const entry = stored as Entry;
    if (
      !entry.request ||
      entry.request.userId !== userId ||
      !gate ||
      (entry.request.device ?? 'mock') !== gate.device ||
      entry.request.intent !== intent ||
      !/^[a-f0-9-]{36}$/i.test(entry.request.key) ||
      !Number.isFinite(Date.parse(entry.request.expiresAt))
    )
      return null;
    // A stored command ID can be queried; a lost POST is never resent automatically.
    const command =
      entry.command && /^[a-f0-9-]{36}$/i.test(entry.command.id)
        ? entry.command
        : undefined;
    return {
      request: { ...entry.request, device: gate.device },
      closing: intent !== 'pedestrian' && entry.closing === true,
      command,
      phase: command ? 'polling' : 'uncertain',
    };
  } catch {
    return null;
  }
}

export function useCommand(
  userId: string | undefined,
  intent: CommandIntent,
  gate: ActiveGate | null | undefined,
) {
  const storageKey = `smartgate.command.${intent}`;
  const [entry, setEntry] = useState<Entry | null>(() =>
    restore(storageKey, userId, intent, gate),
  );
  const current = useRef(entry);
  const busy = useRef(false);
  const mounted = useRef(true);
  const controller = useRef<AbortController | null>(null);
  const deadline = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const capability =
    intent === 'full_open'
      ? 'fullOpening'
      : intent === 'pedestrian'
        ? 'partialOpening'
        : 'stop';
  const canSend =
    !!gate?.permissions.includes('control') && gate.capabilities[capability];

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      controller.current?.abort();
      clearTimeout(deadline.current);
    };
  }, []);

  function update(next: Entry) {
    current.current = next;
    try {
      if (next.phase === 'complete') sessionStorage.removeItem(storageKey);
      else sessionStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      /* The original request remains in memory if storage becomes unavailable. */
    }
    setEntry(next);
  }

  async function execute(next: Entry, lookup: boolean) {
    if (
      busy.current ||
      !userId ||
      next.request.device !== gate?.device ||
      (!lookup && !canSend)
    )
      return;
    busy.current = true;
    controller.current = new AbortController();
    deadline.current = setTimeout(() => controller.current?.abort(), 10_000);
    try {
      const command = await requestCommand(
        next.request,
        controller.current.signal,
        lookup ? next.command?.id : undefined,
      );
      if (!mounted.current) return;
      update({
        request: next.request,
        closing: next.closing,
        command,
        phase: isPending(command) ? 'polling' : 'complete',
        authError: command.reason === 'CONTROL_REVOKED' ? 403 : undefined,
      });
    } catch (error) {
      if (!mounted.current) return;
      const definiteRejection =
        !lookup &&
        error instanceof ApiError &&
        error.status >= 400 &&
        error.status < 500;
      const authError =
        error instanceof ApiError && [401, 403].includes(error.status)
          ? error.status
          : undefined;
      update({
        ...next,
        phase: definiteRejection || authError ? 'complete' : 'uncertain',
        error: error instanceof ApiError ? error.code : 'OUTCOME_UNKNOWN',
        authError,
      });
    } finally {
      clearTimeout(deadline.current);
      busy.current = false;
    }
  }

  // The clock only schedules GET result lookups. POST requires a deliberate click.
  const executeRef = useRef(execute);
  useEffect(() => {
    executeRef.current = execute;
  });
  useEffect(() => {
    if (entry?.phase !== 'polling' || !entry.command) return;
    const poll = () => {
      if (document.visibilityState === 'hidden') return;
      const latest = current.current;
      if (latest?.phase === 'polling' && latest.command)
        void executeRef.current(latest, true);
    };
    const timer = setInterval(poll, 1_000);
    return () => clearInterval(timer);
  }, [entry]);

  function send(closing = false) {
    if (
      !userId ||
      !gate ||
      !canSend ||
      busy.current ||
      (current.current && current.current.phase !== 'complete')
    )
      return;
    const next: Entry = {
      closing: intent !== 'pedestrian' && closing,
      request: {
        userId,
        device: gate.device,
        intent,
        key: crypto.randomUUID(),
        expiresAt: new Date(Date.now() + 15_000).toISOString(),
      },
      phase: 'sending',
    };
    // Store before dispatch so a reload cannot turn an uncertain request into a new one.
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      update({ ...next, phase: 'complete', error: 'STORAGE_UNAVAILABLE' });
      return;
    }
    update(next);
    void execute(next, false);
  }
  function check() {
    const next = current.current;
    if (
      next?.phase === 'uncertain' &&
      !busy.current &&
      (next.command || canSend)
    ) {
      update({ ...next, phase: 'checking' });
      void execute(next, !!next.command);
    }
  }
  return {
    entry,
    send,
    check,
    canCheck: entry?.phase === 'uncertain' && (!!entry.command || canSend),
    unresolved: !!entry && entry.phase !== 'complete',
  };
}
