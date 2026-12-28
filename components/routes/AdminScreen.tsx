"use client";
import {SystemState} from "../application/SystemState";
import {LoadingScreen} from "../application/LoadingScreen";
import {useConfirmation} from "../application/ConfirmationProvider";

import Link from "next/link";
import { invalidateResponse } from "../../lib/response-cache";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useAppFields } from "../application/AppProvider";
import { MusicAdmin } from "./MusicAdmin";
import { AdminFeedbackManagement } from "./AdminFeedbackManagement";
import {
  ActionButton,
  Field,
  Surface,
  Tabs,
} from "../design-system/primitives";
import styles from "./AdminScreen.module.css";
import { CompendiumPagination } from "./CompendiumPagination";
import { AdminModal } from "./AdminModal";
import { AdminDeckLibrary } from "./AdminDeckLibrary";
import { AdminAudit } from "./AdminAudit";
import { TestingLauncher } from "../testing/TestingLauncher";
import { LucideIcon, type LucideIconName } from "../design-system/LucideIcon";
import navigation from "./CompendiumNavigation.module.css";
import { LOBBY_METAS, metaName, type LobbyMeta } from "../../lib/meta-formats";
import { RANKED_DEFAULT_DECK_SIZE, RANKED_MAX_DECK_SIZE, RANKED_MAX_COPY_LIMIT, rankedMeta, rankedCopyLimit, type RankedRuleset } from "../../lib/ranked";
import { RankedRestrictionGallery, type RankedRestriction } from "./RankedRestrictionGallery";
import { markAccountResetReload, removeAccountCache } from "../../lib/account-sync";
import { completedMatchKey } from "../../lib/match-result-navigation";

type AdminTab = "inbox"|"decks"|"ranked"|"brawlers"|"music"|"testing"|"audit";
const destinations: {id:AdminTab;label:string;icon:LucideIconName}[]=[
  {id:"inbox",label:"Inbox",icon:"inbox"},{id:"decks",label:"Decks",icon:"layers"},{id:"ranked",label:"Ranked",icon:"trophy"},{id:"brawlers",label:"Brawlers",icon:"users"},{id:"music",label:"Music",icon:"play"},{id:"testing",label:"Testing",icon:"gamepad-2"},{id:"audit",label:"Audit",icon:"history"},
];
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
};

async function adminRequest(body: Record<string, unknown>) {
  const response = await fetch("/api/admin", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await response.json() as {error?:string};
  if (!response.ok) throw new Error(result.error ?? "Administrator action failed.");
  if (body.action === "ranked-publish" || body.action === "ranked-rollback") invalidateResponse("competitive-rules");
  if (typeof body.action === "string" && /^public-/.test(body.action)) invalidateResponse("public-decks:");
  return result;
}

function useAdminData<T>(section: string, refresh: number, query = "") {
  const [state, setState] = useState<{ loading: boolean; data: T | null; error: string }>({
    loading: true,
    data: null,
    error: "",
  });
  useEffect(() => {
    let active = true;
    setState((current) => ({ ...current, loading: true, error: "" }));
    fetch(`/api/admin?section=${encodeURIComponent(section)}${query?"&"+query:""}`, { cache: "no-store" })
      .then(async (response) => {
        const result = await response.json() as T & {error?:string};
        if (!response.ok) throw new Error(result.error ?? "Administrator data could not be loaded.");
        if (active) setState({ loading: false, data: result as T, error: "" });
      })
      .catch((error) => {
        if (active) setState({ loading: false, data: null, error: error instanceof Error ? error.message : "Administrator data could not be loaded." });
      });
    return () => { active = false; };
  }, [refresh, section, query]);
  return state;
}

export function AdminScreen() {
  const searchParams=useSearchParams();
  const router=useRouter();
  const {authUser,authChecking}=useAppFields(["authUser","authChecking"]);
  const requested=searchParams.get("tab");
  const tab=destinations.some(item=>item.id===requested)?requested as AdminTab:"inbox";
  useEffect(()=>{
    if(authChecking||!authUser?.roles?.includes("administrator"))return;
    if(!requested){try{const last=sessionStorage.getItem("bbp-admin-tab-v1");if(destinations.some(d=>d.id===last))router.replace("/admin?tab="+last);}catch{}}
    else if(destinations.some(d=>d.id===requested)){try{sessionStorage.setItem("bbp-admin-tab-v1",requested);}catch{}}
  },[requested,router,authUser,authChecking]);
  if(authChecking)return <LoadingScreen label="Loading Control Center…"/>;
  if(!authUser?.roles?.includes("administrator"))return <div className={styles.route}><SystemState tone="denied" title="Administrator access required" description="This route is restricted to accounts with the Administrator role." role="alert" actions={<Link className="bb-button bb-button--primary" href="/">Return to Home</Link>}/></div>;
  return <div className={styles.route}>
    <h1 className={styles.adminTitle}>Administrator Control Center</h1>
    <nav className={navigation.navigation+" "+styles.adminNav} aria-label="Administrator sections">
      {destinations.map(({id,label,icon})=><Link className={navigation.button} key={id} href={"/admin?tab="+id} aria-current={tab===id?"page":undefined}><LucideIcon name={icon} className={navigation.icon}/><span className={navigation.label}>{label}</span></Link>)}
    </nav>
    {tab==="inbox"?<AdminFeedbackManagement/>:tab==="decks"?<AdminDeckLibrary/>:tab==="ranked"?<RankedManagement/>:tab==="brawlers"?<UserManagement/>:tab==="music"?<MusicAdmin/>:tab==="testing"?<TestingLauncher key={authUser.id} accountId={authUser.id}/>:<AdminAudit/>}
  </div>;
}

type RankedRulesetAdmin = RankedRuleset;
type RankedAdminData = {
  active: RankedRulesetAdmin;
  draft: RankedRulesetAdmin;
  draftUpdatedAt: number;
  history: RankedRulesetAdmin[];
  indicators: Array<{ firstName: string; secondName: string; seriesCount: number; lastSeen: number; reason: string }>;
  cards: Array<{ catalogId: string; name: string; constructionIdentity: string }>;
};

function RankedManagement() {
  const confirmAction=useConfirmation();
  const { notify } = useAppFields(["notify"]);
  const [refresh, setRefresh] = useState(0);
  const [deckSize, setDeckSize] = useState(RANKED_DEFAULT_DECK_SIZE);
  const [meta, setMeta] = useState<LobbyMeta>(rankedMeta({}));
  const [copyLimit, setCopyLimit] = useState(rankedCopyLimit({}));
  const [view,setView] = useState<"Ruleset"|"History"|"Activity">("Ruleset");
  const [saving,setSaving]=useState(false);
  const [review,setReview]=useState(false);
  const [restrictions, setRestrictions] = useState<RankedRestriction[]>([]);
  const state = useAdminData<RankedAdminData>("ranked", refresh);
  useEffect(() => {
    if (!state.data) return;
    setDeckSize(state.data.draft.deckSize ?? RANKED_DEFAULT_DECK_SIZE);
    setMeta(rankedMeta(state.data.draft));
    setCopyLimit(rankedCopyLimit(state.data.draft));
    setRestrictions(state.data.draft.restrictions.map((item) => ({ ...item })));
  }, [state.data]);
  const signature = (rules: Pick<RankedRuleset, "deckSize" | "meta" | "copyLimit" | "restrictions">) =>
    JSON.stringify([rules.deckSize, rankedMeta(rules), rankedCopyLimit(rules), rules.restrictions.map(x=>[x.constructionIdentity,x.limit,x.reason??""]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])))]);
  const working = { deckSize, meta, copyLimit, restrictions };
  const dirty = state.data && signature(working) !== signature(state.data.draft);
  const draftMatchesActive = state.data ? signature(state.data.draft) === signature(state.data.active) : true;
  const changed = state.data && signature(working) !== signature(state.data.active);
  const valid = Number.isInteger(deckSize) && deckSize >= 1 && deckSize <= RANKED_MAX_DECK_SIZE
    && Number.isInteger(copyLimit) && copyLimit >= 1 && copyLimit <= RANKED_MAX_COPY_LIMIT
    && restrictions.every(item => item.limit < copyLimit);
  const loadRules = (rules: RankedRuleset) => {
    setDeckSize(rules.deckSize); setMeta(rankedMeta(rules)); setCopyLimit(rankedCopyLimit(rules));
    setRestrictions(rules.restrictions.map(item => ({...item})));
  };
  const changes = (before: RankedRuleset, after: typeof working | RankedRuleset) => {
    const beforeLimit = rankedCopyLimit(before), afterLimit = rankedCopyLimit(after);
    const beforeRules = new Map(before.restrictions.map(item => [item.constructionIdentity, item]));
    const afterRules = new Map(after.restrictions.map(item => [item.constructionIdentity, item]));
    return [...new Set([...beforeRules.keys(), ...afterRules.keys()])].flatMap(identity => {
      const previous = beforeRules.get(identity), next = afterRules.get(identity);
      if (previous?.limit === next?.limit && (previous?.reason ?? "") === (next?.reason ?? "")) return [];
      return [{ identity, previous, next, beforeLimit, afterLimit }];
    });
  };
  const mutate = async (body: Record<string, unknown>, message: string) => {
    if(saving)return;
    setSaving(true);
    try {
      await adminRequest({...body, expectedVersion: state.data?.active.version, expectedDraftUpdatedAt: state.data?.draftUpdatedAt});
      notify(message);
      setRefresh((value) => value + 1);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Ranked rules could not be updated.");
    } finally {setSaving(false);setReview(false);}
  };

  return (
    <section className={styles.section} aria-label="Ranked management">
      <Tabs label="Ranked sections" className={styles.rankedTabs}>
        {(["Ruleset","History","Activity"] as const).map(item=><button data-bb-control="button" type="button" className={view===item?"active":""} aria-current={view===item?"page":undefined} key={item} onClick={()=>setView(item)}>{item}</button>)}
      </Tabs>
      <AdminState loading={state.loading} error={state.error} label="Ranked rules" />
      {view==="Ruleset" && state.data && <>
        <Surface elevation="flat" className={styles.rankedToolbar}>
          <div className={styles.rankedHeading}>
            <h2>Ruleset</h2>
            <div className={styles.rankedVersion}>
              <span>Active v{state.data.active.version}</span>
              <span className={styles.rankedStatus} data-status={dirty?"unsaved":draftMatchesActive?"published":"draft"} aria-live="polite">
                {dirty?"Unsaved changes":draftMatchesActive?"Matches published rules":"Saved draft"}
              </span>
            </div>
          </div>
          <div className={styles.rankedFields}>
            <Field label="Ranked Meta"><select data-bb-control="field" disabled={saving} value={meta} onChange={event=>setMeta(event.target.value as LobbyMeta)}>
              {LOBBY_METAS.map(option=><option key={option.id} value={option.id}>{option.name}</option>)}
            </select></Field>
            <Field label="Main Deck size"><input data-bb-control="field" disabled={saving} type="number" min={1} max={RANKED_MAX_DECK_SIZE} step={1} value={deckSize} onChange={event=>setDeckSize(Number(event.target.value))}/></Field>
            <Field label="Default card copy limit"><input data-bb-control="field" disabled={saving} type="number" min={1} max={RANKED_MAX_COPY_LIMIT} step={1} value={copyLimit} onChange={event=>setCopyLimit(Number(event.target.value))}/></Field>
          </div>
          {restrictions.some(item=>item.limit>=copyLimit)&&<div className={styles.rankedWarning} role="status">Some restrictions exceed the new copy limit. <ActionButton tone="quiet" onClick={()=>setRestrictions(items=>items.filter(item=>item.limit<copyLimit))}>Remove redundant restrictions</ActionButton></div>}
          <div className={styles.rankedActions}>
            <ActionButton tone="quiet" disabled={saving||state.loading} onClick={async()=>{if(!dirty||await confirmAction({title:"Reload ruleset",consequence:"Discard unsaved changes and reload the current rules?",confirmLabel:"Reload",danger:false}))setRefresh(value=>value+1)}}>Reload</ActionButton>
            {dirty&&<ActionButton tone="quiet" disabled={saving} onClick={()=>loadRules(state.data!.draft)}>Discard</ActionButton>}
            <ActionButton tone="save" disabled={!dirty||!valid||saving||state.loading} onClick={()=>void mutate({action:"ranked-save-draft",...working},"Draft saved.")}>Save Draft</ActionButton>
            <ActionButton disabled={!changed||!valid||saving||state.loading} onClick={()=>setReview(true)}>Review &amp; Publish</ActionButton>
          </div>
        </Surface>
        <RankedRestrictionGallery eligible={state.data.cards} active={state.data.active.restrictions} working={restrictions} copyLimit={rankedCopyLimit(working)} onChange={setRestrictions}/>
        {review&&<AdminModal title="Review ruleset changes" busy={saving} onClose={()=>setReview(false)}>
          <div className={styles.rankedReview}>
            <p className={styles.rankedReviewVersion}>Version {state.data.active.version} → {state.data.active.version+1}</p>
            <div className={styles.rankedReviewChanges}>
              {meta!==rankedMeta(state.data.active)&&<p>Ranked Meta: {metaName(rankedMeta(state.data.active))} → {metaName(meta)}</p>}
              {deckSize!==state.data.active.deckSize&&<p>Main Deck size: {state.data.active.deckSize} → {deckSize} cards</p>}
              {copyLimit!==rankedCopyLimit(state.data.active)&&<p>Default card copy limit: {rankedCopyLimit(state.data.active)} → {copyLimit}</p>}
              {changes(state.data.active,working).map(({identity,previous,next,beforeLimit,afterLimit})=><div key={identity}>
                <strong>{state.data!.cards.find(x=>x.constructionIdentity===identity)?.name??identity}</strong>
                <p>{previous?.limit??beforeLimit} → {next?.limit??afterLimit} copies</p>
                {(previous?.reason??"")!==(next?.reason??"")&&<p>Reason: {previous?.reason||"None"} → {next?.reason||"None"}</p>}
              </div>)}
            </div>
            <p className={styles.rankedHelp}>New and unstarted matches use the published rules. Ongoing Ranked series keep their locked ruleset.</p>
            <ActionButton disabled={saving||!valid||state.loading} onClick={()=>void mutate({action:"ranked-publish",...working},"Ruleset published.")}>Publish Version {state.data.active.version+1}</ActionButton>
          </div>
        </AdminModal>}
      </>}
      {view==="History"&&state.data&&<Surface elevation="flat" className={styles.rankedList}>
        <h2>Version history</h2>
        {state.data.history.length===0?<p className={styles.rankedEmpty}>No published versions yet.</p>:<>
          <div className={styles.rankedHistoryColumns} aria-hidden="true"><span>Version</span><span>Configuration</span><span>Published</span><span/></div>
          <div className={styles.rankedHistoryRows}>
            {state.data.history.map(version=>{
              const prior=state.data!.history.find(item=>item.version===version.version-1);
              const versionChanges=prior?changes(prior,version):[];
              return <details className={styles.rankedHistoryItem} key={version.version}>
                <summary className={styles.rankedHistorySummary}>
                  <span className={styles.rankedHistoryVersion}><strong>Version {version.version}</strong>{version.version===state.data!.active.version&&<span className={styles.rankedActive}>Active</span>}</span>
                  <span className={styles.rankedSummaryConfig}><strong>{metaName(rankedMeta(version))}</strong><small>{version.deckSize} cards · {rankedCopyLimit(version)} copies · {version.restrictions.length} restrictions</small></span>
                  <time className={styles.rankedSummaryDate} dateTime={version.publishedAt?new Date(version.publishedAt).toISOString():undefined}>{version.publishedAt?new Date(version.publishedAt).toLocaleString():"Initial ruleset"}</time>
                  <LucideIcon name="chevron-right" className={styles.rankedDisclosureIcon} size={18}/>
                </summary>
                <div className={styles.rankedHistoryDetails}>
                  {!prior?<p>Initial ruleset.</p>:<>
                    {rankedMeta(prior)!==rankedMeta(version)&&<p>Meta: {metaName(rankedMeta(prior))} → {metaName(rankedMeta(version))}</p>}
                    {prior.deckSize!==version.deckSize&&<p>Main Deck: {prior.deckSize} → {version.deckSize}</p>}
                    {rankedCopyLimit(prior)!==rankedCopyLimit(version)&&<p>Default copies: {rankedCopyLimit(prior)} → {rankedCopyLimit(version)}</p>}
                    {versionChanges.map(({identity,previous,next,beforeLimit,afterLimit})=><p key={identity}>{state.data!.cards.find(card=>card.constructionIdentity===identity)?.name??identity}: {previous?.limit??beforeLimit} → {next?.limit??afterLimit} copies{previous?.reason!==next?.reason&&" · Reason: "+(previous?.reason||"None")+" → "+(next?.reason||"None")}</p>)}
                    {rankedMeta(prior)===rankedMeta(version)&&prior.deckSize===version.deckSize&&rankedCopyLimit(prior)===rankedCopyLimit(version)&&!versionChanges.length&&<p>No configuration changes.</p>}
                  </>}
                  <ActionButton tone="secondary" disabled={saving||state.loading} onClick={async()=>{
                    if(await confirmAction({title:"Load historical ruleset",consequence:"Replace the working configuration with version "+version.version+"? Nothing is published until you explicitly publish it.",confirmLabel:"Use as Draft",danger:false})){loadRules(version);setView("Ruleset");}
                  }}>Use as Draft</ActionButton>
                </div>
              </details>;
            })}
          </div>
        </>}
      </Surface>}
      {view==="Activity"&&state.data&&<Surface elevation="flat" className={styles.rankedList}>
        <h2>Activity</h2>
        <p className={styles.rankedHelp}>Repeated-opponent indicators · Last 24 hours. Informational only; Ranked play is never blocked or rating-limited automatically.</p>
        {state.data.indicators.length===0?<p className={styles.rankedEmpty}>No repeated-opponent indicators in the last 24 hours.</p>:<>
          <div className={styles.rankedActivityColumns} aria-hidden="true"><span>Brawlers</span><span>Series</span><span>Last activity</span></div>
          <ul className={styles.rankedActivityRows} aria-label="Repeated-opponent indicators">
            {state.data.indicators.map((indicator,index)=><li className={styles.rankedActivityItem} key={indicator.firstName+":"+indicator.secondName+":"+index}>
              <span className={styles.rankedActivityBrawlers}><strong>{indicator.firstName} ↔ {indicator.secondName}</strong><small>{indicator.reason}</small></span>
              <span className={styles.rankedActivitySeries}><span className={styles.rankedMobileLabel}>Series: </span>{indicator.seriesCount}</span>
              <time className={styles.rankedActivityTime} dateTime={new Date(indicator.lastSeen).toISOString()}>{new Date(indicator.lastSeen).toLocaleString()}</time>
            </li>)}
          </ul>
        </>}
      </Surface>}
    </section>
  );
}

function AdminState({ loading, error, label }: { loading: boolean; error: string; label: string }) {
  if (loading) return <LoadingScreen variant="section" label={"Loading "+label+"…"}/>;
  if (error) return <SystemState variant="section" tone="error" title="Data unavailable" description={error}/>;
  return null;
}

function UserManagement() {
  const confirmAction=useConfirmation();
  const { authUser, notify } = useAppFields(["authUser", "notify"]);
  const [refresh, setRefresh] = useState(0);
  const [query, setQuery] = useState("");
  const [role, setRole] = useState("All");
  const [status, setStatus] = useState("All");
  const [sort, setSort] = useState("Newest");
  const [visibility,setVisibility] = useState("All");
  const params=useSearchParams();
  const [selectedId,setSelectedId] = useState(params.get("account")??"");
  const [banReason,setBanReason] = useState("");
  const [scope,setScope] = useState("decks");
  const [busy,setBusy] = useState(false);
  const [page,setPage]=useState(1);
  const filters=new URLSearchParams({q:query,role,status,sort,visibility,page:String(page)}).toString();
  const state=useAdminData<{users:AdminUser[];roles:string[];total:number;page:number;pageSize:number}>("users",refresh,filters);
  const selectedState=useAdminData<{users:AdminUser[];roles:string[]}>("users",refresh,selectedId?"id="+encodeURIComponent(selectedId):"id=__none__");
  const users=state.data?.users??[];
  const selected=selectedState.data?.users.find(user=>user.id===selectedId);
  const total=state.data?.total??0,pageSize=state.data?.pageSize??40;
  useEffect(()=>{if(state.data)setPage(state.data.page);},[state.data]);
  const filter=(setter:(v:string)=>void,value:string)=>{setter(value);setPage(1);};
  const mutate = useCallback(async (body: Record<string, unknown>, message: string) => {
    setBusy(true);
    try {
      await adminRequest(body);
      if (body.action === "reset-user-data" && authUser && body.userId === authUser.id) {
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
          }
        } catch {}
        window.location.reload();
        return;
      }
      notify(message);
      if(body.action==="delete-user")setSelectedId("");
      setRefresh((value) => value + 1);
    } catch (error) { notify(error instanceof Error ? error.message : "Account action failed."); } finally {setBusy(false);}
  }, [authUser, notify]);
  return <section className={styles.section} aria-label="Brawlers">
    <Surface className={styles.userToolbar}>
      <Field label="Search Brawlers"><input data-bb-control="field" type="search" value={query} onChange={e=>filter(setQuery,e.target.value)} placeholder="Name, email or ID…"/></Field>
      <Field label="Role"><select data-bb-control="field" value={role} onChange={e=>filter(setRole,e.target.value)}><option>All</option><option value="player">Player</option><option value="administrator">Administrator</option><option value="moderator">Moderator</option></select></Field>
      <Field label="Status"><select data-bb-control="field" value={status} onChange={e=>filter(setStatus,e.target.value)}><option>All</option><option>Active</option><option>Banned</option></select></Field>
      <Field label="Social visibility"><select data-bb-control="field" value={visibility} onChange={e=>filter(setVisibility,e.target.value)}><option>All</option><option>Visible</option><option>Hidden</option></select></Field>
      <Field label="Sort"><select data-bb-control="field" value={sort} onChange={e=>filter(setSort,e.target.value)}><option>Newest</option><option>Oldest</option><option value="Name">Name A–Z</option><option>Name Z–A</option></select></Field>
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
    <small>{total} Brawlers</small>
    <CompendiumPagination page={page} totalPages={Math.max(1,Math.ceil(total/pageSize))} totalResults={total} pageSize={pageSize} noun="Brawlers" onPageChange={setPage}/>
    {selectedId&&!selected&&!selectedState.loading&&<SystemState tone="error" title="Account unavailable" description={selectedState.error||"The selected account no longer exists."}/>}
    {selected&&<AdminModal title="Manage Account" busy={busy||selectedState.loading} onClose={()=>setSelectedId("")}>
      <div className={styles.accountDetails}>
        <header><h3>{selected.displayName}</h3><p>{selected.email}</p><small>Registered {new Date(selected.createdAt).toLocaleDateString()}</small></header>
        {selected.protected&&<p>This account is protected.</p>}
        <fieldset disabled={busy||selectedState.loading||selected.protected}><legend>Account roles</legend>
          {(selectedState.data?.roles??[]).map(candidate=><label key={candidate}><input data-bb-control="choice" type="checkbox" checked={selected.roles.includes(candidate)} disabled={candidate==="administrator"&&selected.id===authUser?.id} onChange={async e=>{const enabled=e.target.checked;if(await confirmAction({title:"Change account role",objectName:selected.displayName,consequence:`${enabled?"Grant":"Revoke"} ${candidate} privileges?`,confirmLabel:"Confirm",danger:false}))void mutate({action:"set-role",userId:selected.id,role:candidate,enabled},"Account roles updated.");}}/>{candidate==="administrator"?"Administrator":"Moderator"}</label>)}
          <label><input type="checkbox" checked={!selected.socialHidden} onChange={e=>void mutate({action:"set-social-hidden",userId:selected.id,hidden:!e.target.checked},"Player list visibility updated.")}/>Visible in player list</label>
        </fieldset>
        <fieldset disabled={busy||selectedState.loading||selected.protected}><legend>Account access</legend>
          {selected.banned?<><p>Banned: {selected.banReason||"No reason recorded"}</p><ActionButton tone="secondary" onClick={async()=>{if(await confirmAction({title:"Unban account",objectName:selected.displayName,consequence:"Restore account access?",confirmLabel:"Unban",danger:false}))void mutate({action:"unban-user",userId:selected.id},"Account unbanned.");}}>Unban Account</ActionButton></>:<>
          <Field label="Ban reason"><textarea data-bb-control="field" value={banReason} onChange={e=>setBanReason(e.target.value)} rows={3}/></Field><button className="bb-button" type="button" disabled={!banReason.trim()||selected.id===authUser?.id} onClick={async()=>{if(await confirmAction({title:"Ban account",objectName:selected.displayName,consequence:"Revoke account access and authenticated sessions?",confirmLabel:"Ban Account"}))void mutate({action:"ban-user",userId:selected.id,reason:banReason.trim()},"Account banned.");}}>Ban Account</button></>}
        </fieldset>
        <fieldset disabled={busy||selectedState.loading||(selected.protected&&selected.id!==authUser?.id)}><legend>Reset account data</legend>
          <Field label="Data to reset"><select data-bb-control="field" value={scope} onChange={e=>setScope(e.target.value)}><option value="decks">Decks and draft</option><option value="history">Match history</option><option value="achievements">Achievements</option><option value="settings">Settings</option><option value="profile">Local profile</option><option value="all">All synced data</option></select></Field>
          <button type="button" className="bb-button" onClick={async()=>{if(await confirmAction({title:"Reset account data",objectName:selected.displayName,consequence:`Reset ${scope==="all"?"all synced account data":scope}?`,confirmLabel:"Reset Data"}))void mutate({action:"reset-user-data",userId:selected.id,scope},"Account data reset.");}}>Reset Data</button>
        </fieldset>
        <Link href={"/admin?tab=audit&resource="+encodeURIComponent(selected.id)}>Administrative history</Link>
        {!selected.protected&&<button type="button" className="bb-button" disabled={busy||selectedState.loading||selected.id===authUser?.id} onClick={async()=>{if(await confirmAction({title:"Delete account",objectName:selected.displayName,consequence:"Permanently delete this account and its associated data?",confirmLabel:"Delete Account"}))void mutate({action:"delete-user",userId:selected.id},"Account deleted.");}}>Delete Account</button>}
      </div>
    </AdminModal>}
  </section>;
}

