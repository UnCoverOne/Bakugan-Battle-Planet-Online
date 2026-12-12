import { useCallback, useEffect, useRef, useState } from "react";
import type { LobbyInviteSummary } from "../../lib/social";

type Inbox = {
  accountId: string;
  items: LobbyInviteSummary[];
  error: string;
};

const empty: LobbyInviteSummary[] = [];

export function useInvitationInbox(accountId?: string) {
  const [state, setState] = useState<Inbox>();
  const request = useRef<AbortController | null>(null);
  const current = accountId && state?.accountId === accountId ? state : undefined;
  const items = current?.items ?? empty;

  useEffect(() => {
    setState(undefined);
    return () => { request.current?.abort(); };
  }, [accountId]);

  const refreshInvitations = useCallback(async () => {
    if (!accountId) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    try {
      const response = await fetch("/api/social?action=invitations", {
        cache: "no-store",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
      });
      if (!response.ok) throw new Error();
      const data = await response.json() as { accountId: string; invitations: LobbyInviteSummary[] };
      if (controller.signal.aborted) return;
      if (data.accountId !== accountId || !Array.isArray(data.invitations)) throw new Error();
      const valid = data.invitations.filter(item => item.expiresAt > Date.now());
      setState({ accountId, items: valid, error: "" });
    } catch {
      if (!controller.signal.aborted) setState(previous => ({
        accountId, items: previous?.accountId === accountId ? previous.items : empty,
        error: "Could not refresh invitations.",
      }));
    }
  }, [accountId]);

  useEffect(() => {
    if (!items.length) return;
    const next = Math.min(...items.map(item => item.expiresAt));
    const timer = window.setTimeout(() => {
      setState(previous => previous && { ...previous, items: previous.items.filter(item => item.expiresAt > Date.now()) });
    }, Math.max(0, next - Date.now()));
    return () => window.clearTimeout(timer);
  }, [items]);

  return { invitations: items, invitationError: current?.error ?? "", refreshInvitations };
}
