"use client";
import {SystemState} from "../application/SystemState";
import {LoadingScreen} from "../application/LoadingScreen";
import {useConfirmation} from "../application/ConfirmationProvider";

import Link from "next/link";
import { invalidateResponse } from "../../lib/response-cache";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { validateDeck, type DeckRecord } from "../../lib/data";
import { notifyOfflinePublicDecksUpdated } from "../../lib/public-deck-cache";
import { useAppFields } from "../application/AppProvider";
import { notifyAdministratorAiVisibilityChanged } from "../application/useAdministratorAiVisibility";
import { MusicAdmin } from "./MusicAdmin";
import { AdminPatchEditor } from "./AdminPatchEditor";
import { AdminFeedbackManagement } from "./AdminFeedbackManagement";
import { AdministratorCardManagement } from "./AdministratorCardManagement";
import {
  ActionButton,
  Field,
  RouteHero,
  StatusChip,
  Surface,
  Tabs,
} from "../design-system/primitives";
import styles from "./AdminScreen.module.css";
import { AdminModal } from "./AdminModal";
import { RANKED_DEFAULT_DECK_SIZE } from "../../lib/ranked";
import { RankedRestrictionGallery, type RankedRestriction } from "./RankedRestrictionGallery";
import { markAccountResetReload, removeAccountCache } from "../../lib/account-sync";
import { completedMatchKey } from "../../lib/match-result-navigation";

type AdminTab = "patches" | "ai" | "offline" | "cards" | "music" | "ranked" | "users" | "feedback";
type AiDeckItem = { id: string; deck: DeckRecord; enabled: boolean; updatedAt: number };
type OfflineDeckSlot = { id: string; deck: DeckRecord | null; source: "bundled" | "managed"; updatedAt: number };
type AdminUser = {
  id: string;
  email: string;
  displayName: string;
  faction: string;
  createdAt: number;
  updatedAt: number;
  dataUpdatedAt?: number;
  roles: string[];
  protected: boolean;
  banned: boolean;
  socialHidden: boolean;
  bannedAt?: number;
  banReason: string;
  deckCount: number;
  matchCount: number;
};

async function adminRequest(body: Record<string, unknown>) {
  const response = await fetch("/api/admin", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? "Administrator action failed.");
  if (body.action === "ranked-publish" || body.action === "ranked-rollback") invalidateResponse("competitive-rules");
  if (typeof body.action === "string" && /^(public|offline)-/.test(body.action)) invalidateResponse("public-decks:");
  return result;
}

function useAdminData<T>(section: string, refresh: number) {
  const [state, setState] = useState<{ loading: boolean; data: T | null; error: string }>({
    loading: true,
    data: null,
    error: "",
  });
  useEffect(() => {
    let active = true;
    setState((current) => ({ ...current, loading: true, error: "" }));
    fetch(`/api/admin?section=${encodeURIComponent(section)}`, { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw new Error(result.error ?? "Administrator data could not be loaded.");
        if (active) setState({ loading: false, data: result as T, error: "" });
      })
      .catch((error) => {
        if (active) setState({ loading: false, data: null, error: error instanceof Error ? error.message : "Administrator data could not be loaded." });
      });
    return () => { active = false; };
  }, [refresh, section]);
  return state;
}

export function AdminScreen() {
  const searchParams = useSearchParams();
  const { authUser } = useAppFields(["authUser"]);
  const requested = searchParams.get("tab");
  const tab: AdminTab = requested === "patches" || requested === "offline" || requested === "cards" || requested === "music" || requested === "ranked" || requested === "users" || requested === "feedback" ? requested : "ai";
  if (!authUser?.roles?.includes("administrator")) {
    return (
      <div className={styles.route}>
        <SystemState tone="denied" title="Administrator access required" description="This route is restricted to accounts with the Administrator role." role="alert" actions={<Link className="bb-button bb-button--primary" href="/">Return to Home</Link>}/>
      </div>
    );
  }
  return (
    <div className={styles.route}>
      <RouteHero
        eyebrow="ADMINISTRATOR"
        title="Control Centre"
        description="Manage AI loadouts, cards, player submissions, soundtrack, public content, and accounts."
        aside={<StatusChip tone="danger">Restricted</StatusChip>}
      />
      <Tabs className={styles.tabs} label="Administrator sections">
        <Link className={tab === "ai" ? "active" : ""} aria-current={tab === "ai" ? "page" : undefined} href="/admin?tab=ai">AI Management</Link>
        <Link className={tab === "offline" ? "active" : ""} aria-current={tab === "offline" ? "page" : undefined} href="/admin?tab=offline">Offline Decks</Link>
        <Link className={tab === "cards" ? "active" : ""} aria-current={tab === "cards" ? "page" : undefined} href="/admin?tab=cards">Card Management</Link>
        <Link className={tab === "music" ? "active" : ""} aria-current={tab === "music" ? "page" : undefined} href="/admin?tab=music">Music</Link>
        <Link className={tab === "patches" ? "active" : ""} aria-current={tab === "patches" ? "page" : undefined} href="/admin?tab=patches">Patch Notes</Link>
        <Link className={tab === "ranked" ? "active" : ""} aria-current={tab === "ranked" ? "page" : undefined} href="/admin?tab=ranked">Ranked Play</Link>
        <Link className={tab === "users" ? "active" : ""} aria-current={tab === "users" ? "page" : undefined} href="/admin?tab=users">User Management</Link>
        <Link className={tab === "feedback" ? "active" : ""} aria-current={tab === "feedback" ? "page" : undefined} href="/admin?tab=feedback">Feedback &amp; Reports</Link>
      </Tabs>
      {tab === "ai" && <AiManagement />}
      {tab === "offline" && <OfflineDeckManagement />}
      {tab === "cards" && <AdministratorCardManagement />}
      {tab === "music" && <MusicAdmin />}
      {tab === "patches" && <AdminPatchEditor />}
      {tab === "ranked" && <RankedManagement />}
      {tab === "users" && <UserManagement />}
      {tab === "feedback" && <AdminFeedbackManagement />}
    </div>
  );
}

type RankedRulesetAdmin = { version: number; deckSize: number; restrictions: RankedRestriction[]; publishedAt: number };
type RankedAdminData = {
  active: RankedRulesetAdmin;
  draft: RankedRulesetAdmin;
  history: RankedRulesetAdmin[];
  indicators: Array<{ firstName: string; secondName: string; seriesCount: number; lastSeen: number; reason: string }>;
  cards: Array<{ catalogId: string; name: string; constructionIdentity: string }>;
};

function RankedManagement() {
  const confirmAction=useConfirmation();
  const { notify } = useAppFields(["notify"]);
  const [refresh, setRefresh] = useState(0);
  const [deckSize, setDeckSize] = useState(RANKED_DEFAULT_DECK_SIZE);
  const [view,setView] = useState<"Ruleset"|"History"|"Activity">("Ruleset");
  const [saving,setSaving]=useState(false);
  const [review,setReview]=useState(false);
  const [restrictions, setRestrictions] = useState<RankedRestriction[]>([]);
  const state = useAdminData<RankedAdminData>("ranked", refresh);
  useEffect(() => {
    if (!state.data) return;
    setDeckSize(state.data.draft.deckSize ?? RANKED_DEFAULT_DECK_SIZE);
    setRestrictions(state.data.draft.restrictions.map((item) => ({ ...item })));
  }, [state.data]);
  const signature=(size:number,items:RankedRestriction[])=>JSON.stringify([size,items.map(x=>[x.constructionIdentity,x.limit,x.reason??""]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])))]);
  const dirty=state.data&&signature(deckSize,restrictions)!==signature(state.data.draft.deckSize,state.data.draft.restrictions);
  const changed=state.data&&signature(deckSize,restrictions)!==signature(state.data.active.deckSize,state.data.active.restrictions);
  const valid=Number.isInteger(deckSize)&&deckSize>=1&&deckSize<=200;
  const mutate = async (body: Record<string, unknown>, message: string) => {
    if(saving)return;
    setSaving(true);
    try {
      await adminRequest(body);
      notify(message);
      setRefresh((value) => value + 1);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Ranked rules could not be updated.");
    } finally {setSaving(false);setReview(false);}
  };
  return (
    <section className={styles.section}>
      <Tabs label="Ranked sections">{(["Ruleset","History","Activity"] as const).map(item=><button type="button" className={view===item?"active":""} aria-current={view===item?"page":undefined} key={item} onClick={()=>setView(item)}>{item}</button>)}</Tabs>
      <AdminState loading={state.loading} error={state.error} label="Ranked rules" />
      {view==="Ruleset" && state.data && <><p>Active version {state.data.active.version}</p><Surface className={styles.rankedToolbar}>
        <Field label="Required Main Deck size">
          <input type="number" min={1} max={200} step={1} value={deckSize} onChange={(event) => setDeckSize(Number(event.target.value))} />
        </Field>
        <div className={styles.rowActions}>
          {dirty&&<ActionButton tone="quiet" disabled={saving} onClick={()=>{setDeckSize(state.data!.draft.deckSize);setRestrictions(state.data!.draft.restrictions)}}>Discard</ActionButton>}
          <ActionButton tone="secondary" disabled={!dirty||!valid||saving||state.loading} onClick={()=>void mutate({action:"ranked-save-draft",restrictions,deckSize},"Draft saved.")}>Save Draft</ActionButton>
          <ActionButton disabled={!changed||!valid||saving||state.loading} onClick={()=>setReview(true)}>Review &amp; Publish</ActionButton>
        </div>
      </Surface>
      <RankedRestrictionGallery eligible={state.data.cards} active={state.data.active.restrictions} working={restrictions} onChange={setRestrictions}/>
      {review&&<AdminModal title="Review ruleset changes" busy={saving} onClose={()=>setReview(false)}>
        <div className={styles.accountDetails}>
          <p>Version {state.data.active.version} → {state.data.active.version+1}</p>
          {deckSize!==state.data.active.deckSize&&<p>Main Deck size: {state.data.active.deckSize} → {deckSize} cards</p>}
          {[...new Set([...state.data.active.restrictions,...restrictions].map(x=>x.constructionIdentity))].map(identity=>{
            const before=state.data!.active.restrictions.find(x=>x.constructionIdentity===identity),after=restrictions.find(x=>x.constructionIdentity===identity);
            if((before?.limit??3)===(after?.limit??3)&&(before?.reason??"")===(after?.reason??""))return null;
            return <div key={identity}><strong>{state.data!.cards.find(x=>x.constructionIdentity===identity)?.name??identity}</strong><p>{before?.limit??3} → {after?.limit??3} copies</p>{(before?.reason??"")!==(after?.reason??"")&&<p>Reason: {before?.reason||"None"} → {after?.reason||"None"}</p>}</div>;
          })}
          <p>Publishing changes the active Competitive format. Affected decks may require updates.</p>
          <ActionButton disabled={saving||!valid} onClick={()=>void mutate({action:"ranked-publish",restrictions,deckSize},"Ruleset published.")}>Publish Version {state.data.active.version+1}</ActionButton>
        </div>
      </AdminModal>}</>}
      {view==="Activity" && <Surface className={styles.rankedHistory}>
        <h3>Activity indicators</h3>
        <p>Informational only. Ranked play is never blocked or rating-limited automatically.</p>
        {state.data?.indicators.length ? state.data.indicators.map((indicator) => <div key={`${indicator.firstName}:${indicator.secondName}`}>
          <span>{indicator.firstName} ↔ {indicator.secondName}</span>
          <small>{indicator.seriesCount} series · {indicator.reason} · {new Date(indicator.lastSeen).toLocaleString()}</small>
          <StatusChip tone="warning">REVIEW</StatusChip>
        </div>) : <p>No repeated-opponent indicators in the last 24 hours.</p>}
      </Surface>}
      {view==="History" && state.data?.history.length ? <Surface className={styles.rankedHistory}>
        <h3>Version history</h3>
        {state.data.history.map((version) => <div key={version.version}>
          <span>Version {version.version}</span><small>{version.deckSize}-card Competitive · {version.restrictions.length} restrictions · {new Date(version.publishedAt).toLocaleString()}</small>
          <button onClick={async() => {
            if (await confirmAction({title:"Load historical ruleset",consequence:`Replace the working configuration with version ${version.version}? Nothing is published until you explicitly publish it.`,confirmLabel:"Use as Draft",danger:false})) {setDeckSize(version.deckSize);setRestrictions(version.restrictions.map(item=>({...item})));setView("Ruleset");}
          }}>Use as Draft</button>
        </div>)}
      </Surface> : null}
    </section>
  );
}

function AdminState({ loading, error, label }: { loading: boolean; error: string; label: string }) {
  if (loading) return <LoadingScreen variant="section" label={"Loading "+label+"…"}/>;
  if (error) return <SystemState variant="section" tone="error" title="Data unavailable" description={error}/>;
  return null;
}

function AiManagement() {
  const confirmAction=useConfirmation();
  const router = useRouter();
  const { decks: localDecks, setBuilderDeck, notify } = useAppFields(["decks", "setBuilderDeck", "notify"]);
  const [refresh, setRefresh] = useState(0);
  const [selection, setSelection] = useState("");
  const state = useAdminData<{ decks: AiDeckItem[] }>("ai-decks", refresh);
  const visibilityState = useAdminData<{ revealAiCards: boolean }>("ai-visibility", refresh);
  const mutate = useCallback(async (body: Record<string, unknown>, message: string) => {
    try {
      await adminRequest(body);
      notify(message);
      setRefresh((value) => value + 1);
    } catch (error) {
      notify(error instanceof Error ? error.message : "AI deck action failed.");
    }
  }, [notify]);
  const updateAiVisibility = async (enabled: boolean) => {
    try {
      const result = await adminRequest({ action: "ai-visibility", enabled }) as {
        revealAiCards: boolean;
      };
      notifyAdministratorAiVisibilityChanged(result.revealAiCards);
      notify(result.revealAiCards
        ? "Training AI hand and Energy cards will be shown face up."
        : "Training AI hidden cards will use their card backs.");
      setRefresh((value) => value + 1);
    } catch (error) {
      notify(error instanceof Error ? error.message : "AI visibility could not be updated.");
    }
  };
  const add = async () => {
    const deck = localDecks.find((candidate: DeckRecord) => candidate.id === selection);
    if (!deck) return;
    await mutate({ action: "ai-add", deck }, `${deck.name} added to the AI deck pool.`);
    setSelection("");
  };
  const edit = (item: AiDeckItem) => {
    setBuilderDeck({ ...item.deck, cardIds: [...item.deck.cardIds], coreIds: [...item.deck.coreIds], bakuganIds: [...item.deck.bakuganIds], factions: [...item.deck.factions] });
    router.push(`/builder/${encodeURIComponent(`admin-ai:${item.id}`)}?returnTo=${encodeURIComponent("/admin?tab=ai")}`);
  };
  return (
    <section className={styles.section}>
      <div className={styles.sectionHeading}>
        <div><span>AI MANAGEMENT</span><h2>Deck Management</h2><p>Only enabled, valid decks can be selected for Training AI matches.</p></div>
        <div className={styles.addDeck}>
          <Field label="Add one of my decks">
            <select value={selection} onChange={(event) => setSelection(event.target.value)}>
              <option value="">Choose a saved deck…</option>
              {localDecks.map((deck: DeckRecord) => <option value={deck.id} key={deck.id}>{deck.name}{validateDeck(deck).isLegal ? "" : " (invalid)"}</option>)}
            </select>
          </Field>
          <ActionButton disabled={!selection} onClick={add}>Add Deck</ActionButton>
        </div>
      </div>
      <Surface className={styles.aiVisibilityControl}>
        <div className={styles.aiVisibilityCopy}>
          <span>ADMINISTRATOR MATCH TOOLS</span>
          <h3>Reveal Training AI hidden cards</h3>
          <p>Show the faces of the Training AI opponent’s Hand and Energy cards during local AI matches. Online opponents remain hidden.</p>
        </div>
        <label className={`${styles.switch} ${styles.featureSwitch}`}>
          <input
            type="checkbox"
            role="switch"
            aria-label="Reveal Training AI Hand and Energy cards"
            checked={Boolean(visibilityState.data?.revealAiCards)}
            disabled={visibilityState.loading || Boolean(visibilityState.error)}
            onChange={(event) => void updateAiVisibility(event.target.checked)}
          />
          <span>{visibilityState.data?.revealAiCards ? "On" : "Off"}</span>
        </label>
      </Surface>
      <AdminState loading={visibilityState.loading} error={visibilityState.error} label="AI visibility preference" />
      <AdminState loading={state.loading} error={state.error} label="AI decks" />
      <div className={styles.deckRows}>
        {state.data?.decks.map((item) => {
          const report = validateDeck(item.deck);
          return (
            <Surface as="article" className={styles.deckRow} key={item.id}>
              <label className={styles.switch}>
                <input
                  type="checkbox"
                  checked={item.enabled}
                  onChange={(event) => void mutate({ action: "ai-toggle", id: item.id, enabled: event.target.checked }, `${item.deck.name} ${event.target.checked ? "enabled" : "disabled"} for AI selection.`)}
                />
                <span>{item.enabled ? "Enabled" : "Disabled"}</span>
              </label>
              <div><h3>{item.deck.name}</h3><p>{item.deck.factions.join(" · ") || "No factions"}</p></div>
              <StatusChip tone={report.isLegal ? "success" : "danger"}>{report.isLegal ? "Legal" : `${report.issues.length} issues`}</StatusChip>
              <div className={styles.rowActions}>
                <button onClick={() => edit(item)}>Open in Deck Editor</button>
                <button className={styles.danger} onClick={async() => {
                  if (await confirmAction({title:"Delete AI deck",objectName:item.deck.name,consequence:"Remove this deck from the AI deck pool?",confirmLabel:"Delete"})) {
                    void mutate({ action: "ai-delete", id: item.id }, `${item.deck.name} removed from the AI deck pool.`);
                  }
                }}>Delete</button>
              </div>
            </Surface>
          );
        })}
      </div>
    </section>
  );
}

function OfflineDeckManagement() {
  const confirmAction=useConfirmation();
  const router = useRouter();
  const { decks: localDecks, setBuilderDeck, notify } = useAppFields(["decks", "setBuilderDeck", "notify"]);
  const [refresh, setRefresh] = useState(0);
  const [selection, setSelection] = useState<Record<string, string>>({});
  const state = useAdminData<{ slots: OfflineDeckSlot[] }>("offline-decks", refresh);

  const mutate = async (body: Record<string, unknown>, message: string) => {
    try {
      await adminRequest(body);
      notify(message);
      notifyOfflinePublicDecksUpdated();
      setRefresh((value) => value + 1);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Offline fallback deck action failed.");
    }
  };

  const replaceSlot = (slot: OfflineDeckSlot) => {
    const deckId = selection[slot.id] ?? "";
    const deck = localDecks.find((candidate: DeckRecord) => candidate.id === deckId);
    if (!deck) return;
    void mutate({ action: "offline-update", id: slot.id, deck }, `${deck.name} assigned to ${slot.id}.`);
  };

  const editSlot = (slot: OfflineDeckSlot) => {
    if (!slot.deck) return;
    setBuilderDeck({
      ...slot.deck,
      cardIds: [...slot.deck.cardIds],
      coreIds: [...slot.deck.coreIds],
      bakuganIds: [...slot.deck.bakuganIds],
      factions: [...slot.deck.factions],
      tags: [...(slot.deck.tags ?? [])],
    });
    router.push(`/builder/${encodeURIComponent(`admin-offline:${slot.id}`)}?returnTo=${encodeURIComponent("/admin?tab=offline")}`);
  };

  return (
    <section className={styles.section}>
      <div className={styles.sectionHeading}>
        <div>
          <span>OFFLINE PUBLIC DECKS</span>
          <h2>Fallback Deck Slots</h2>
          <p>These three decks are cached by online clients for offline use only. They never appear in the normal online Public Deck library.</p>
        </div>
        <StatusChip tone="info">3 SLOTS</StatusChip>
      </div>
      <AdminState loading={state.loading} error={state.error} label="offline fallback decks" />
      <div className={styles.deckRows}>
        {state.data?.slots.map((slot, index) => {
          const report = slot.deck ? validateDeck(slot.deck) : null;
          const selectedDeck = localDecks.find((deck: DeckRecord) => deck.id === (selection[slot.id] ?? ""));
          return (
            <Surface as="article" className={styles.deckRow} key={slot.id}>
              <StatusChip tone={slot.deck ? "success" : "warning"}>SLOT {index + 1}</StatusChip>
              <div>
                <h3>{slot.deck?.name ?? "Empty slot"}</h3>
                <p>{slot.source === "bundled" ? "Bundled first-run default" : slot.deck ? "Administrator-managed fallback" : "Administrator-cleared slot"}</p>
              </div>
              <StatusChip tone={report?.isLegal ? "success" : slot.deck ? "danger" : "neutral"}>
                {report ? (report.isLegal ? "Legal" : `${report.issues.length} issues`) : "Empty"}
              </StatusChip>
              <div className={styles.addDeck}>
                <Field label="Replace from My Decks">
                  <select value={selection[slot.id] ?? ""} onChange={(event) => setSelection((current) => ({ ...current, [slot.id]: event.target.value }))}>
                    <option value="">Choose a saved deck…</option>
                    {localDecks.map((deck: DeckRecord) => {
                      const legal = validateDeck(deck).isLegal;
                      return <option disabled={!legal} value={deck.id} key={deck.id}>{deck.name}{legal ? "" : " (invalid)"}</option>;
                    })}
                  </select>
                </Field>
                <button disabled={!selectedDeck || !validateDeck(selectedDeck).isLegal} onClick={() => replaceSlot(slot)}>Replace</button>
              </div>
              <div className={styles.rowActions}>
                <button disabled={!slot.deck} onClick={() => editSlot(slot)}>Open in Deck Editor</button>
                <button className={styles.danger} disabled={!slot.deck} onClick={async() => {
                  if (await confirmAction({title:"Clear fallback slot",consequence:`Clear offline fallback slot ${index+1}?`,confirmLabel:"Clear Slot"})) {
                    void mutate({ action: "offline-clear", id: slot.id }, `Offline fallback slot ${index + 1} cleared.`);
                  }
                }}>Clear Slot</button>
                <button disabled={slot.source === "bundled"} onClick={async() => {
                  if (await confirmAction({title:"Restore fallback slot",consequence:`Restore bundled default for offline fallback slot ${index+1}?`,confirmLabel:"Restore",danger:false})) {
                    void mutate({ action: "offline-reset", id: slot.id }, `Offline fallback slot ${index + 1} restored to its bundled default.`);
                  }
                }}>Restore Default</button>
              </div>
            </Surface>
          );
        })}
      </div>
    </section>
  );
}

function UserManagement() {
  const confirmAction=useConfirmation();
  const { authUser, notify } = useAppFields(["authUser", "notify"]);
  const [refresh, setRefresh] = useState(0);
  const state = useAdminData<{ users: AdminUser[]; roles: string[] }>("users", refresh);
  const [query, setQuery] = useState("");
  const [role, setRole] = useState("All");
  const [status, setStatus] = useState("All");
  const [sort, setSort] = useState("Newest");
  const [visibility,setVisibility] = useState("All");
  const [selectedId,setSelectedId] = useState("");
  const [banReason,setBanReason] = useState("");
  const [scope,setScope] = useState("decks");
  const [busy,setBusy] = useState(false);
  const selected = state.data?.users.find(user=>user.id===selectedId);
  const users = useMemo(() => (state.data?.users ?? []).filter((user) => {
    const search = `${user.displayName} ${user.email} ${user.id}`.toLowerCase();
    return (!query || search.includes(query.toLowerCase()))
      && (role === "All" || (role==="player"?user.roles.length===0:user.roles.includes(role)))
      && (visibility==="All" || user.socialHidden===(visibility==="Hidden"))
      && (status === "All" || (status === "Banned" ? user.banned : !user.banned));
  }).sort((left, right) => {
    if (sort === "Name") return left.displayName.localeCompare(right.displayName);
    if (sort === "Name Z–A") return right.displayName.localeCompare(left.displayName);
    if (sort === "Oldest") return Number(left.createdAt)-Number(right.createdAt);
    return Number(right.createdAt) - Number(left.createdAt);
  }), [query, role, sort, state.data?.users, status, visibility]);
  const mutate = useCallback(async (body: Record<string, unknown>, message: string) => {
    setBusy(true);
    try {
      await adminRequest(body);
      if (body.action === "reset-user-data" && body.userId === authUser?.id) {
        // Refresh the signed-in user from the server; a reset must not leave
        // old in-memory account data visible or ready for synchronization.
        try {
          markAccountResetReload(localStorage, authUser.id, String(body.scope ?? "all"));
          removeAccountCache(localStorage, authUser.id);
          if (body.scope === "history" || body.scope === "all") {
            const savedMatch = JSON.parse(localStorage.getItem("bbp-active-match-v1") ?? "null");
            // A completed local session must not create a fresh history result
            // after reloading an intentionally empty archive. Unfinished games
            // are retained for a history-only reset.
            if (body.scope === "all" || completedMatchKey(savedMatch)) {
              localStorage.removeItem("bbp-active-match-v1");
            }
            sessionStorage.removeItem("bbp-open-replay-v1");
            localStorage.removeItem("bbp-open-replay-v1");
          }
        } catch {}
        window.location.reload();
        return;
      }
      notify(message);
      setRefresh((value) => value + 1);
    } catch (error) { notify(error instanceof Error ? error.message : "Account action failed."); } finally {setBusy(false);}
  }, [authUser, notify]);
  return <section className={styles.section} aria-label="Brawlers">
    <Surface className={styles.userToolbar}>
      <Field label="Search Brawlers"><input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Name, email or ID…"/></Field>
      <Field label="Role"><select value={role} onChange={e=>setRole(e.target.value)}><option>All</option><option value="player">Player</option><option value="administrator">Administrator</option><option value="moderator">Moderator</option></select></Field>
      <Field label="Status"><select value={status} onChange={e=>setStatus(e.target.value)}><option>All</option><option>Active</option><option>Banned</option></select></Field>
      <Field label="Social visibility"><select value={visibility} onChange={e=>setVisibility(e.target.value)}><option>All</option><option>Visible</option><option>Hidden</option></select></Field>
      <Field label="Sort"><select value={sort} onChange={e=>setSort(e.target.value)}><option>Newest</option><option>Oldest</option><option value="Name">Name A–Z</option><option>Name Z–A</option></select></Field>
    </Surface>
    <AdminState loading={state.loading} error={state.error} label="Brawlers"/>
    <div className={styles.directory}>
      {users.map(user=><div className={styles.directoryRow} key={user.id}>
        <Link className={styles.directoryIdentity} href={`/brawlers/${encodeURIComponent(user.id)}`}><strong>{user.displayName}</strong><small>{new Date(user.createdAt).toLocaleDateString()}</small></Link>
        <span>{user.roles.length?user.roles.map(role=>role==="administrator"?"Administrator":"Moderator").join(" · "):"Player"}</span>
        <span>{[user.banned?"Banned":null,user.socialHidden?"Hidden":null,user.protected?"Protected":null].filter(Boolean).join(" · ")||"Active"}</span>
        <ActionButton tone="secondary" onClick={()=>{setSelectedId(user.id);setBanReason("");setScope("decks");}}>Manage Account</ActionButton>
      </div>)}
      {!state.loading&&!state.error&&!users.length&&<SystemState tone="empty" title="No matching Brawlers" description="Change your search or filters."/>}
    </div>
    <small>{users.length} Brawlers</small>
    {selected&&<AdminModal title="Manage Account" busy={busy||state.loading} onClose={()=>setSelectedId("")}>
      <div className={styles.accountDetails}>
        <header><h3>{selected.displayName}</h3><p>{selected.email}</p><small>Registered {new Date(selected.createdAt).toLocaleDateString()}</small></header>
        {selected.protected&&<p>This account is protected.</p>}
        <fieldset disabled={busy||state.loading||selected.protected}><legend>Account roles</legend>
          {(state.data?.roles??[]).map(candidate=><label key={candidate}><input type="checkbox" checked={selected.roles.includes(candidate)} disabled={candidate==="administrator"&&selected.id===authUser?.id} onChange={async e=>{const enabled=e.target.checked;if(await confirmAction({title:"Change account role",objectName:selected.displayName,consequence:`${enabled?"Grant":"Revoke"} ${candidate} privileges?`,confirmLabel:"Confirm",danger:false}))void mutate({action:"set-role",userId:selected.id,role:candidate,enabled},"Account roles updated.");}}/>{candidate==="administrator"?"Administrator":"Moderator"}</label>)}
          <label><input type="checkbox" checked={!selected.socialHidden} onChange={e=>void mutate({action:"set-social-hidden",userId:selected.id,hidden:!e.target.checked},"Social visibility updated.")}/>Visible in social panel</label>
        </fieldset>
        <fieldset disabled={busy||state.loading||selected.protected}><legend>Account access</legend>
          {selected.banned?<><p>Banned: {selected.banReason||"No reason recorded"}</p><ActionButton tone="secondary" onClick={async()=>{if(await confirmAction({title:"Unban account",objectName:selected.displayName,consequence:"Restore account access?",confirmLabel:"Unban",danger:false}))void mutate({action:"unban-user",userId:selected.id},"Account unbanned.");}}>Unban Account</ActionButton></>:<>
          <Field label="Ban reason"><textarea value={banReason} onChange={e=>setBanReason(e.target.value)} rows={3}/></Field><button className="bb-button bb-button--secondary" type="button" disabled={!banReason.trim()} onClick={async()=>{if(await confirmAction({title:"Ban account",objectName:selected.displayName,consequence:"Revoke account access and authenticated sessions?",confirmLabel:"Ban Account"}))void mutate({action:"ban-user",userId:selected.id,reason:banReason.trim()},"Account banned.");}}>Ban Account</button></>}
        </fieldset>
        <fieldset disabled={busy||state.loading||(selected.protected&&selected.id!==authUser?.id)}><legend>Reset account data</legend>
          <Field label="Data to reset"><select value={scope} onChange={e=>setScope(e.target.value)}><option value="decks">Decks and draft</option><option value="history">Match history</option><option value="achievements">Achievements</option><option value="settings">Settings</option><option value="profile">Local profile</option><option value="all">All synced data</option></select></Field>
          <button type="button" className="bb-button bb-button--secondary" onClick={async()=>{if(await confirmAction({title:"Reset account data",objectName:selected.displayName,consequence:`Reset ${scope==="all"?"all synced account data":scope}?`,confirmLabel:"Reset Data"}))void mutate({action:"reset-user-data",userId:selected.id,scope},"Account data reset.");}}>Reset Data</button>
        </fieldset>
        {!selected.protected&&<button type="button" className="bb-button bb-button--secondary" disabled={busy||state.loading||selected.id===authUser?.id} onClick={async()=>{if(await confirmAction({title:"Delete account",objectName:selected.displayName,consequence:"Permanently delete this account and its associated data?",confirmLabel:"Delete Account"}))void mutate({action:"delete-user",userId:selected.id},"Account deleted.");}}>Delete Account</button>}
      </div>
    </AdminModal>}
  </section>;
}
