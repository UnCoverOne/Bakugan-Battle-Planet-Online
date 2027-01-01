"use client";

import {unpackSocialSnapshot,type CompactSocialSnapshot} from "../../lib/social-snapshot-transport";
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
import { SOCIAL_AWAY_MS, SOCIAL_ACTIVITY_REPORT_MS, SOCIAL_INVITE_POLL_MS, type SocialAccountSummary, type SocialSnapshot, type OutgoingLobbyInviteSummary } from "../../lib/social";
import { readJsonResponse } from "../../lib/json-response";
import { useAppFields } from "../application/AppProvider";
import { EMPTY_INBOX, type MessageInbox } from "../../lib/social-messages";
import { useInvitationInbox } from "./useInvitationInbox";
import { messageRequest } from "./message-client";
import {useAudioMixer} from "../application/audio/AudioProvider";
import {enqueueSocialNotifications,isSocialNotificationRoute,type SocialNotification,type SocialNotificationInput} from "../../lib/social-notifications";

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
  notifications: SocialNotification[];
  dismissNotification(id:string):void;
  openNotification(item:SocialNotification):void;
  highlightedRequest:string|null;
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
  const userId=authUser?.id;
  const router = useRouter();
  const pathname=usePathname();
  const mixer=useAudioMixer();
  const routeRef=useRef(pathname);routeRef.current=pathname;
  const [notifications,setNotifications]=useState<SocialNotification[]>([]);
  const [highlightedRequest,setHighlightedRequest]=useState<string|null>(null);
  const publish=useCallback((items:SocialNotificationInput[])=>{
    if(!items.length||!isSocialNotificationRoute(routeRef.current))return;
    setNotifications(current=>enqueueSocialNotifications(current,items));
    // One sound per delivery batch; invitations take precedence over other events.
    const preferred=items.find(item=>item.kind==="invite")??items.find(item=>item.kind==="friend")??items[0];
    mixer?.notification(preferred.kind);
  },[mixer]);
  const dismissNotification=useCallback((id:string)=>setNotifications(current=>current.filter(item=>item.id!==id)),[]);
  useEffect(()=>{
    if(!isSocialNotificationRoute(pathname))setNotifications([]);
    setHighlightedRequest(null);
  },[pathname]);
  const [directorySnapshot, setSnapshot] = useState<SocialSnapshot>(EMPTY_SNAPSHOT);
  const { invitations, outgoingInvitations, invitationError, invitationsLoaded, refreshInvitations, confirmOutgoing, resolveInvitation } = useInvitationInbox(userId);
  const knownInvitations=useRef<{userId?:string;initialized:boolean;ids:Set<string>}>({initialized:false,ids:new Set()});
  useEffect(()=>{
    const known=knownInvitations.current;
    if(known.userId!==userId){knownInvitations.current={userId,initialized:false,ids:new Set()};}
    if(!invitationsLoaded||invitationError||!userId)return;
    const next=knownInvitations.current;
    if(next.initialized){
      const events:SocialNotificationInput[]=invitations.filter(item=>item.availability==="open"&&!next.ids.has(item.id)).map(item=>({kind:"invite",targetId:item.id,sender:item.inviter.displayName,mode:item.mode}));
      publish(events);
    }
    const available=new Set(invitations.filter(item=>item.availability==="open").map(item=>item.id));
    setNotifications(current=>current.some(item=>item.kind==="invite"&&!available.has(item.targetId))?current.filter(item=>item.kind!=="invite"||available.has(item.targetId)):current);
    next.ids=new Set(invitations.map(item=>item.id));
    next.initialized=true;
  },[userId,invitations,invitationsLoaded,invitationError,publish]);
  const lobbySession=useLobbySession();
  const recovery=lobbySession.recovery;
  const snapshot=useMemo<SocialSnapshot>(()=>{
    const room=recovery.status==="member"?recovery.lobby:null;
    const membership=recovery.status==="member"?recovery.membership:null;
    const activeLobby=room&&membership&&room.hostMemberId===membership.id&&room.mode!=="training"&&!room.currentSeriesId&&room.members.length===1
      ?{code:room.code,format:room.configuration.structure,rulesFormat:room.configuration.format,openSlots:1}:null;
    return {...directorySnapshot,activeLobby};
  },[directorySnapshot,recovery]);
  const activeUser=useRef(userId);activeUser.current=userId;
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [inbox,setInbox]=useState<MessageInbox>(EMPTY_INBOX);
  const [inboxRevision,setInboxRevision]=useState(0);
  const [messageError,setMessageError]=useState("");
  const [socialError,setSocialError]=useState("");
  const [tab,setTab]=useState<SocialTab>("Brawlers");
  const [peer,setPeer]=useState<SocialAccountSummary|null>(null);
  const knownRequests=useRef<Set<string>|null>(null);
  const knownMessages=useRef<Map<string,number>|null>(null);
  const visiblePeer=useRef<string|null>(null);
  visiblePeer.current=open&&tab==="Messages"?peer?.userId??null:null;
  useEffect(()=>{setOpen(false);},[pathname]);
  const inboxGeneration=useRef(0);
  const inboxPending=useRef<Promise<void>|null>(null);
  const inboxQueued=useRef(false);
  const snapshotRef=useRef(snapshot);
  snapshotRef.current=snapshot;
  const refreshInbox=useCallback(()=>{
    if(!userId){setInbox(EMPTY_INBOX);return Promise.resolve();}
    if(inboxPending.current){inboxQueued.current=true;return inboxPending.current;}
    const generation=++inboxGeneration.current;
    const run=async()=>{
      do {
        inboxQueued.current=false;
        try {
          const result=await messageRequest<{inbox:MessageInbox}>();
          if(generation===inboxGeneration.current&&activeUser.current===userId){
            const previous=knownMessages.current;
            const messages:SocialNotificationInput[]=[];
            const accounts=[...(result.inbox.accounts??[]),...snapshotRef.current.friends,...snapshotRef.current.onlineBrawlers,...snapshotRef.current.offlineBrawlers,...snapshotRef.current.incomingRequests,...snapshotRef.current.outgoingRequests];
            for(const item of result.inbox.conversations){
              if(previous&&item.unread>0&&item.latest.senderId===item.peerId&&item.latest.id>(previous.get(item.peerId)??0)&&!(visiblePeer.current===item.peerId&&document.visibilityState==="visible")){
                const account=accounts.find(account=>account.userId===item.peerId);
                messages.push({kind:"message",targetId:item.peerId,sender:account?.displayName??"Brawler",account,body:item.latest.body});
              }
            }
            knownMessages.current=new Map(result.inbox.conversations.map(item=>[item.peerId,item.latest.id]));
            publish(messages);
            setInbox(result.inbox);setInboxRevision(n=>n+1);setMessageError("");
          }
        } catch(error) {
          if(generation===inboxGeneration.current)setMessageError(error instanceof Error?error.message:"Messages unavailable.");
        }
      } while(generation===inboxGeneration.current&&inboxQueued.current);
    };
    const pending=run().finally(()=>{if(inboxPending.current===pending)inboxPending.current=null;});
    inboxPending.current=pending;
    return pending;
  },[userId,publish]);
  useEffect(()=>()=>{inboxGeneration.current++;inboxPending.current=null;inboxQueued.current=false;},[]);
  const directory=useRef(new Map<string,SocialAccountSummary>());
  const directoryRevision=useRef<number|null>(null);
  const requestId = useRef(0);
  const refreshing = useRef(false);
  const refreshQueued = useRef(false);
  const refreshLatest = useRef<() => Promise<void>>(async () => {});
  const refreshTimer=useRef<ReturnType<typeof setTimeout>|null>(null);


  const refresh = useCallback(async () => {
    if (!userId) {
      setSnapshot(EMPTY_SNAPSHOT);
      return;
    }
    if (refreshing.current) { refreshQueued.current = true; return; }
    refreshing.current = true;
    const current = ++requestId.current;
    setLoading(true);
    try {
      const response = await fetch("/api/social?action=snapshot&compact=1"+(directoryRevision.current===null?"":"&directory="+directoryRevision.current), { cache: "no-store", signal: AbortSignal.timeout(12_000) });
      const result = await readJsonResponse(response, "Social data returned an invalid response.") as { snapshot?: SocialSnapshot; compact?:CompactSocialSnapshot; error?: string };
      if (!response.ok || !result.compact) throw new Error(result.error ?? "Social data is unavailable.");
      if (current === requestId.current) {
        const decoded=unpackSocialSnapshot(result.compact,directory.current);
        directory.current=decoded.accounts;directoryRevision.current=result.compact.revision;
        const previous=knownRequests.current;
        const incoming=decoded.snapshot.incomingRequests;
        const incomingIds=new Set(incoming.map(account=>account.userId));
        knownRequests.current=incomingIds;
        if(previous){
          const events:SocialNotificationInput[]=incoming.filter(account=>!previous.has(account.userId)).map(account=>({kind:"friend",targetId:account.userId,sender:account.displayName}));
          publish(events);
        }
        setNotifications(current=>current.some(item=>item.kind==="friend"&&!incomingIds.has(item.targetId))?current.filter(item=>item.kind!=="friend"||incomingIds.has(item.targetId)):current);
        setSnapshot(decoded.snapshot);setSocialError("");
      }
    } catch (error) {
      if(current===requestId.current)directoryRevision.current=null;
      if (current === requestId.current) setSocialError(error instanceof Error ? error.message : "Social data is unavailable.");
    } finally {
      if (current === requestId.current) setLoading(false);
      refreshing.current = false;
      if (refreshQueued.current) {
        refreshQueued.current = false;
        if(refreshTimer.current===null)refreshTimer.current=setTimeout(()=>{refreshTimer.current=null;void refreshLatest.current();},100);
      }
    }
  }, [userId,publish]);
  useEffect(() => {
    if(refreshTimer.current!==null){clearTimeout(refreshTimer.current);refreshTimer.current=null;}
    refreshLatest.current = refresh;
    directory.current=new Map();directoryRevision.current=null;
    knownRequests.current=null;knownMessages.current=null;
    requestId.current += 1;
    setSnapshot(EMPTY_SNAPSHOT);
    setLoading(false);
    setSocialError("");
  }, [userId, refresh]);

  useEffect(() => {
    if (!userId) return;
    void refresh(); void refreshInbox(); void refreshInvitations();
    const refreshVisible = () => {
      if (document.visibilityState === "visible" && navigator.onLine) { void refresh(); void refreshInbox(); }
    };
    const interval = window.setInterval(refreshVisible, open ? 20_000 : 60_000);
    const recovered=()=>{refreshVisible();if(document.visibilityState==="visible"&&navigator.onLine)void refreshInvitations();};
    document.addEventListener("visibilitychange", recovered);
    window.addEventListener("online",recovered);
    return () => { window.clearInterval(interval); document.removeEventListener("visibilitychange", recovered); window.removeEventListener("online",recovered); };
  }, [userId, open, refresh, refreshInbox, refreshInvitations]);
  useEffect(()=>{
    if(!userId)return;
    const timer=window.setInterval(()=>{if(document.visibilityState==="visible"&&navigator.onLine)void refreshInvitations();},SOCIAL_INVITE_POLL_MS);
    return ()=>window.clearInterval(timer);
  },[userId,refreshInvitations]);

  useEffect(() => {
    if (!userId) return;
    let socket: WebSocket | null = null;
    let invalidationTimer:ReturnType<typeof setTimeout>|undefined;
    const invalidate=()=>{if(invalidationTimer===undefined)invalidationTimer=setTimeout(()=>{invalidationTimer=undefined;void refresh();},50);};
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
      socket.addEventListener("open", () => { attempts = 0; reportActivity(true); void refreshInvitations(); });
      socket.addEventListener("message", (event) => {
        if (disposed) return;
        let message: { type?: string; actorId?: string } = {};
        try { message = JSON.parse(String(event.data)) as { type?: string; actorId?: string }; } catch { return; }
        if(message.type==="lobby.chat-changed"){window.dispatchEvent(new Event("bbp:lobby-chat-changed"));return;}
        if (message.type === "lobby.invite-accepted") {
          notify("Lobby invitation accepted.");
          void refreshInvitations();void refresh();
          return;
        }
        if (message.type === "lobby.invite-cancelled") {
          notify("Lobby invitation cancelled.");
          void refreshInvitations();
          return;
        }
        if (message.type === "lobby.invite-declined") {
          void refreshInvitations();
          notify("Lobby invitation declined.");
          return;
        }
        if (message.type === "lobby.invited" || message.type === "lobby.invite-responded") {
          // A notification appears only after the authoritative inbox confirms a new invite.
          void refreshInvitations();
          return;
        }
        if (message.type === "message.changed") {
          void refreshInbox();
          const current=snapshotRef.current;
          if(message.actorId&&message.actorId!==userId&&![...current.friends,...current.onlineBrawlers,...current.offlineBrawlers].some(account=>account.userId===message.actorId)) void refresh();
        } else if (message.type !== "pong") {
          invalidate();
          if(message.type==="presence.snapshot"){ void refreshInbox(); void refreshInvitations(); }
        }
      });
      socket.addEventListener("close", () => {
        if (disposed) return;
        const delay = Math.min(30_000, 1_000 * 2 ** Math.min(attempts, 5))*(0.8+Math.random()*0.4);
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
      if(invalidationTimer!==undefined)clearTimeout(invalidationTimer);
      if (retry) window.clearTimeout(retry);
      window.removeEventListener("online", reconnect);
      window.clearInterval(activityTimer);
      for (const event of activityEvents) window.removeEventListener(event, interact);
      socket?.close(1000, "Page closed");
    };
  }, [userId, notify, refresh, refreshInbox, refreshInvitations]);

  // Lobby membership and eligibility change independently of the Social menu.
  const lobbyKey=recovery.status==="member"
    ? [recovery.lobby.id,recovery.lobby.mode,recovery.lobby.currentSeriesId,recovery.lobby.members.length,recovery.lobby.configuration.format,recovery.lobby.configuration.structure].join(":")
    : recovery.status;
  useEffect(()=>{if(userId){void refresh();void refreshInvitations();}},[userId,lobbyKey,refresh,refreshInvitations]);

  const perform = useCallback(async (action: string, account?: SocialAccountSummary, inviteId?: string) => {
    if (!userId) {
      setOpen(false);
      requestAccountAccess("login");
      return;
    }
    const body: Record<string, unknown> = { action };
    if (account) body.targetId = account.userId;
    if (action === "invite") body.lobbyCode = snapshot.activeLobby?.code;
    if (inviteId) body.inviteId = inviteId;
    const isInvitation=action==="invite"||Boolean(inviteId);
    let result:{error?:string;accountId?:string;serverTime?:number;invitation?:OutgoingLobbyInviteSummary;lobby?:{code:string;format:"bo1"|"bo3";joined?:boolean};alreadyPending?:boolean};
    try{
      const response=await fetch("/api/social",{method:"POST",headers:{"content-type":"application/json","x-social-account":userId},body:JSON.stringify(body),signal:AbortSignal.timeout(12_000)});
      result=await readJsonResponse(response,"Social action returned an invalid response.") as typeof result;
      if(activeUser.current!==userId)return;
      if(!response.ok)throw new Error(result.error??"Social action failed.");
      if(isInvitation&&result.accountId!==userId)throw new Error("Invitation response could not be verified. Refresh and retry.");
      if(action==="invite"){
        if(!result.invitation?.id||result.invitation.recipient?.userId!==account?.userId||!Number.isFinite(result.serverTime))throw new Error("Invitation delivery could not be confirmed. Refresh and retry.");
        confirmOutgoing(result.invitation,result.serverTime!);
      }else if(inviteId){
        if(action==="accept-invite"&&!result.lobby?.joined)throw new Error("Lobby admission could not be confirmed. Refresh and retry.");
        resolveInvitation(inviteId);
      }
    }catch(error){
      if(activeUser.current!==userId)return;
      if(!isInvitation)void refresh();
      if(error instanceof Error&&(error.name==="TimeoutError"||error.name==="AbortError"||error instanceof TypeError))throw new Error("Request could not be confirmed. Check your connection and retry.");
      throw error;
    }finally{if(isInvitation&&activeUser.current===userId)void refreshInvitations();}
    if(action==="accept-invite"&&result.lobby){
      setOpen(false);await lobbySession.refresh();
      if(activeUser.current!==userId)return;
      router.push("/play/lobby");notify("Lobby invitation accepted.");return;
    }
    const success: Record<string, string> = {
      "request-friend": "Friend request sent.",
      "accept-friend": "Friend added.",
      "decline-friend": "Friend request declined.",
      "cancel-friend": "Friend request cancelled.",
      "remove-friend": "Friend removed.",
      invite: result.alreadyPending?"Invitation already pending.":"Lobby invitation sent.",
      "cancel-invite":"Lobby invitation cancelled.",
      "decline-invite": "Lobby invitation declined.",
    };
    if (success[action]) notify(success[action]);
    if (!isInvitation) await refresh();
  }, [userId, notify, refresh, refreshInvitations, requestAccountAccess, router, snapshot.activeLobby?.code, lobbySession, confirmOutgoing, resolveInvitation]);

  const openConversation=useCallback((account:SocialAccountSummary)=>{setHighlightedRequest(null);setPeer(account);setTab("Messages");setOpen(true);},[]);
  const openNotification=useCallback((item:SocialNotification)=>{
    dismissNotification(item.id);
    if(item.kind==="message"){
      const snapshot=snapshotRef.current;
      const account=[...(inbox.accounts??[]),...snapshot.friends,...snapshot.onlineBrawlers,...snapshot.offlineBrawlers,...snapshot.incomingRequests,...snapshot.outgoingRequests].find(account=>account.userId===item.targetId)??item.account;
      if(account){openConversation(account);return;}
      setPeer(null);setTab("Messages");setHighlightedRequest(null);
    }else{
      setTab("Requests");setHighlightedRequest(item.id);
    }
    setOpen(true);
  },[dismissNotification,inbox.accounts,openConversation]);
  const value = useMemo(() => ({ notifications,dismissNotification,openNotification,highlightedRequest,invitations, outgoingInvitations, invitationError, invitationsLoaded, refreshInvitations, confirmOutgoing, resolveInvitation, snapshot, inbox, inboxRevision, messageError, socialError, tab, setTab, peer, setPeer, openConversation, refreshInbox, open, setOpen, loading, refresh, perform }), [notifications,dismissNotification,openNotification,highlightedRequest,invitations, outgoingInvitations, invitationError, invitationsLoaded, refreshInvitations, confirmOutgoing, resolveInvitation, snapshot, inbox, inboxRevision, messageError, socialError, tab, peer, openConversation, refreshInbox, open, loading, refresh, perform]);
  return <SocialContext.Provider value={value}>{children}</SocialContext.Provider>;
}



