"use client";

import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useLobbySession } from "../application/LobbySessionProvider";
import { SOCIAL_AWAY_MS, SOCIAL_ACTIVITY_REPORT_MS, type SocialAccountSummary, type SocialSnapshot } from "../../lib/social";
import { readJsonResponse } from "../../lib/json-response";
import { useAppFields } from "../application/AppProvider";
import { EMPTY_INBOX, type MessageInbox } from "../../lib/social-messages";
import { useInvitationInbox } from "./useInvitationInbox";
import { messageRequest } from "./message-client";

const EMPTY_SNAPSHOT: SocialSnapshot = {
  friends: [],
  incomingRequests: [],
  outgoingRequests: [],
  onlineBrawlers: [],
  offlineBrawlers: [],
  activeLobby: null,
  unreadCount: 0,
};

export type SocialTab = "Brawlers" | "Messages" | "Requests";
type SocialContextValue = ReturnType<typeof useInvitationInbox> & {
  inbox: MessageInbox;
  inboxRevision: number;
  messageError: string;
  socialError: string;
  tab: SocialTab;
  setTab(tab: SocialTab): void;
  peer: SocialAccountSummary | null;
  setPeer(peer: SocialAccountSummary | null): void;
  openConversation(peer: SocialAccountSummary): void;
  refreshInbox(): Promise<void>;
  snapshot: SocialSnapshot;
  open: boolean;
  setOpen(open: boolean): void;
  loading: boolean;
  refresh(): Promise<void>;
  perform(action: string, account?: SocialAccountSummary, inviteId?: string): Promise<void>;
};

const SocialContext = createContext<SocialContextValue | null>(null);

export function useSocial() {
  const value = useContext(SocialContext);
  if (!value) throw new Error("useSocial must be used inside SocialProvider.");
  return value;
}

export function SocialProvider({ children }: { children: ReactNode }) {
  const {
    authUser,
    notify,
    requestAccountAccess,
  } = useAppFields(["authUser", "notify", "requestAccountAccess"]);
  const router = useRouter();
  const [snapshot, setSnapshot] = useState<SocialSnapshot>(EMPTY_SNAPSHOT);
  const { invitations, invitationError, refreshInvitations } = useInvitationInbox(authUser?.id);
  const lobbySession=useLobbySession();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [inbox,setInbox]=useState<MessageInbox>(EMPTY_INBOX);
  const [inboxRevision,setInboxRevision]=useState(0);
  const [messageError,setMessageError]=useState("");
  const [socialError,setSocialError]=useState("");
  const [tab,setTab]=useState<SocialTab>("Brawlers");
  const [peer,setPeer]=useState<SocialAccountSummary|null>(null);
  const pathname=usePathname();
  useEffect(()=>{setOpen(false);},[pathname]);
  const inboxGeneration=useRef(0);
  const inboxPending=useRef<Promise<void>|null>(null);
  const inboxQueued=useRef(false);
  const snapshotRef=useRef(snapshot);
  snapshotRef.current=snapshot;
  const refreshInbox=useCallback(()=>{
    if(!authUser){setInbox(EMPTY_INBOX);return Promise.resolve();}
    if(inboxPending.current){inboxQueued.current=true;return inboxPending.current;}
    const generation=++inboxGeneration.current;
    const run=async()=>{
      do {
        inboxQueued.current=false;
        try {
          const result=await messageRequest<{inbox:MessageInbox}>();
          if(generation===inboxGeneration.current){setInbox(result.inbox);setInboxRevision(n=>n+1);setMessageError("");}
        } catch(error) {
          if(generation===inboxGeneration.current)setMessageError(error instanceof Error?error.message:"Messages unavailable.");
        }
      } while(generation===inboxGeneration.current&&inboxQueued.current);
    };
    const pending=run().finally(()=>{if(inboxPending.current===pending)inboxPending.current=null;});
    inboxPending.current=pending;
    return pending;
  },[authUser]);
  useEffect(()=>()=>{inboxGeneration.current++;inboxPending.current=null;inboxQueued.current=false;},[]);
  const requestId = useRef(0);
  const refreshing = useRef(false);
  const refreshQueued = useRef(false);
  const refreshLatest = useRef<() => Promise<void>>(async () => {});


  const refresh = useCallback(async () => {
    if (!authUser) {
      setSnapshot(EMPTY_SNAPSHOT);
      return;
    }
    if (refreshing.current) { refreshQueued.current = true; return; }
    refreshing.current = true;
    const current = ++requestId.current;
    setLoading(true);
    try {
      const response = await fetch("/api/social?action=snapshot", { cache: "no-store", signal: AbortSignal.timeout(12_000) });
      const result = await readJsonResponse(response, "Social data returned an invalid response.") as { snapshot?: SocialSnapshot; error?: string };
      if (!response.ok || !result.snapshot) throw new Error(result.error ?? "Social data is unavailable.");
      if (current === requestId.current) { setSnapshot(result.snapshot); setSocialError(""); }
    } catch (error) {
      if (current === requestId.current) setSocialError(error instanceof Error ? error.message : "Social data is unavailable.");
    } finally {
      if (current === requestId.current) setLoading(false);
      refreshing.current = false;
      if (refreshQueued.current) {
        refreshQueued.current = false;
        void refreshLatest.current();
      }
    }
  }, [authUser]);
  useEffect(() => {
    refreshLatest.current = refresh;
    requestId.current += 1;
    setSnapshot(EMPTY_SNAPSHOT);
    setLoading(false);
    setSocialError("");
  }, [authUser, refresh]);

  useEffect(() => {
    if (!authUser) return;
    void refresh(); void refreshInbox(); void refreshInvitations();
    const refreshVisible = () => {
      if (document.visibilityState === "visible" && navigator.onLine) { void refresh(); void refreshInbox(); void refreshInvitations(); }
    };
    const interval = window.setInterval(refreshVisible, open ? 20_000 : 60_000);
    document.addEventListener("visibilitychange", refreshVisible);
    window.addEventListener("online",refreshVisible);
    return () => { window.clearInterval(interval); document.removeEventListener("visibilitychange", refreshVisible); window.removeEventListener("online",refreshVisible); };
  }, [authUser, open, refresh, refreshInbox, refreshInvitations]);

  useEffect(() => {
    if (!authUser) return;
    let socket: WebSocket | null = null;
    let retry: number | undefined;
    let attempts = 0;
    let disposed = false;
    let lastInteraction = document.visibilityState === "visible" ? Date.now() : Date.now() - SOCIAL_AWAY_MS;
    let lastReportedInteraction = 0;
    let lastReport = 0;
    const reportActivity = (force = false) => {
      if (socket?.readyState !== WebSocket.OPEN) return;
      const now = Date.now();
      if (!force && (lastReportedInteraction === lastInteraction || now - lastReport < SOCIAL_ACTIVITY_REPORT_MS)) return;
      socket.send("activity:" + Math.min(SOCIAL_AWAY_MS, Math.max(0, now - lastInteraction)));
      lastReport = now;
      lastReportedInteraction = lastInteraction;
    };
    const interact = (event: Event) => {
      if (!event.isTrusted || document.visibilityState !== "visible") return;
      const now = Date.now();
      const wasAway = now - lastInteraction >= SOCIAL_AWAY_MS;
      lastInteraction = now;
      reportActivity(wasAway);
    };
    const activityEvents = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"] as const;
    for (const event of activityEvents) window.addEventListener(event, interact, { passive: true });
    const activityTimer = window.setInterval(() => reportActivity(), SOCIAL_ACTIVITY_REPORT_MS);
    const connect = () => {
      if (disposed || !navigator.onLine || socket?.readyState===WebSocket.OPEN || socket?.readyState===WebSocket.CONNECTING) return;
      if(retry){window.clearTimeout(retry);retry=undefined;}
      const protocol = location.protocol === "https:" ? "wss:" : "ws:";
      socket = new WebSocket(`${protocol}//${location.host}/api/social/socket`, "bbp-social-v1");
      socket.addEventListener("open", () => { attempts = 0; reportActivity(true); });
      socket.addEventListener("message", (event) => {
        if (disposed) return;
        let message: { type?: string; actorId?: string } = {};
        try { message = JSON.parse(String(event.data)) as { type?: string; actorId?: string }; } catch { return; }
        if (message.type === "lobby.invite-declined") {
          notify("Lobby invitation declined.");
          return;
        }
        if (message.type === "lobby.invited" || message.type === "lobby.invite-responded") {
          if (message.type === "lobby.invited") notify("New lobby invitation received.");
          void refreshInvitations();
          return;
        }
        if (message.type === "message.changed") {
          void refreshInbox();
          const current=snapshotRef.current;
          if(message.actorId&&message.actorId!==authUser.id&&![...current.friends,...current.onlineBrawlers,...current.offlineBrawlers].some(account=>account.userId===message.actorId)) void refresh();
        } else if (message.type !== "pong") {
          void refresh();
          if(message.type==="presence.snapshot"){ void refreshInbox(); void refreshInvitations(); }
        }
      });
      socket.addEventListener("close", () => {
        if (disposed) return;
        const delay = Math.min(30_000, 1_000 * 2 ** Math.min(attempts, 5));
        attempts += 1;
        retry = window.setTimeout(connect, delay);
      });
    };
    const reconnect = () => {
      if (socket?.readyState === WebSocket.OPEN || socket?.readyState === WebSocket.CONNECTING) return;
      connect();
    };
    connect();
    window.addEventListener("online", reconnect);
    return () => {
      disposed = true;
      if (retry) window.clearTimeout(retry);
      window.removeEventListener("online", reconnect);
      window.clearInterval(activityTimer);
      for (const event of activityEvents) window.removeEventListener(event, interact);
      socket?.close(1000, "Page closed");
    };
  }, [authUser, notify, refresh, refreshInbox, refreshInvitations]);

  // Lobby membership and eligibility change independently of the Social menu.
  const recovery=lobbySession.recovery;
  const lobbyKey=recovery.status==="member"
    ? [recovery.lobby.id,recovery.lobby.mode,recovery.lobby.currentSeriesId,recovery.lobby.members.length,recovery.lobby.configuration.format,recovery.lobby.configuration.structure].join(":")
    : recovery.status;
  useEffect(()=>{if(authUser)void refresh();},[authUser,lobbyKey,refresh]);

  const perform = useCallback(async (action: string, account?: SocialAccountSummary, inviteId?: string) => {
    if (!authUser) {
      setOpen(false);
      requestAccountAccess("login");
      return;
    }
    const body: Record<string, unknown> = { action };
    if (account) body.targetId = account.userId;
    if (action === "invite") body.lobbyCode = snapshot.activeLobby?.code;
    if (inviteId) body.inviteId = inviteId;
    const response = await fetch("/api/social", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(12_000),
    });
    const result = await readJsonResponse(response, "Social action returned an invalid response.") as {
      error?: string;
      lobby?: { code: string; format: "bo1" | "bo3"; joined?: boolean };
    };
    if (inviteId) void refreshInvitations();
    if (!response.ok) { void refresh(); throw new Error(result.error ?? "Social action failed."); }
    if (action === "accept-invite" && result.lobby) {
      setOpen(false);
      await lobbySession.refresh();
      router.push("/play/lobby");
      notify("Lobby invitation accepted.");
      return;
    }
    const success: Record<string, string> = {
      "request-friend": "Friend request sent.",
      "accept-friend": "Friend added.",
      "decline-friend": "Friend request declined.",
      "cancel-friend": "Friend request cancelled.",
      "remove-friend": "Friend removed.",
      invite: "Lobby invitation sent.",
      "decline-invite": "Lobby invitation declined.",
    };
    if (success[action]) notify(success[action]);
    if (!inviteId) await refresh();
  }, [authUser, notify, refresh, refreshInvitations, requestAccountAccess, router, snapshot.activeLobby?.code, lobbySession]);

  const openConversation=useCallback((account:SocialAccountSummary)=>{setPeer(account);setTab("Messages");setOpen(true);},[]);
  const value = useMemo(() => ({ invitations, invitationError, refreshInvitations, snapshot, inbox, inboxRevision, messageError, socialError, tab, setTab, peer, setPeer, openConversation, refreshInbox, open, setOpen, loading, refresh, perform }), [invitations, invitationError, refreshInvitations, snapshot, inbox, inboxRevision, messageError, socialError, tab, peer, openConversation, refreshInbox, open, loading, refresh, perform]);
  return <SocialContext.Provider value={value}>{children}</SocialContext.Provider>;
}

