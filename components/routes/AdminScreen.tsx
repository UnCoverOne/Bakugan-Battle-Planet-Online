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
  StatusChip,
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
import { RANKED_DEFAULT_DECK_SIZE } from "../../lib/ranked";
import { RankedRestrictionGallery, type RankedRestriction } from "./RankedRestrictionGallery";
import { markAccountResetReload, removeAccountCache } from "../../lib/account-sync";
import { completedMatchKey } from "../../lib/match-result-navigation";

type AdminTab = "inbox"|"decks"|"ranked"|"brawlers"|"music"|"testing"|"audit";
const legacy:Record<string,AdminTab>={feedback:"inbox",ai:"decks",offline:"decks",users:"brawlers"};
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
  const tab=destinations.some(item=>item.id===requested)?requested as AdminTab:legacy[requested??""]??"inbox";
  useEffect(()=>{
    if(authChecking||!authUser?.roles?.includes("administrator"))return;
    if(!requested){try{const last=sessionStorage.getItem("bbp-admin-tab-v1");if(destinations.some(d=>d.id===last))router.replace("/admin?tab="+last);}catch{}}
    else if(requested==="cards"){router.replace("/compendium");}
    else if(requested==="patches"){router.replace("/updates");}
    else if(requested==="achievements"||requested==="rewards"){router.replace("/profile/achievements");}
    else if(legacy[requested])router.replace("/admin?tab="+legacy[requested]+(requested==="ai"?"&kind=ai":""));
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
      if(body.action==="delete-user")setSelectedId("");
      setRefresh((value) => value + 1);
    } catch (error) { notify(error instanceof Error ? error.message : "Account action failed."); } finally {setBusy(false);}
  }, [authUser, notify]);
  return <section className={styles.section} aria-label="Brawlers">
    <Surface className={styles.userToolbar}>
      <Field label="Search Brawlers"><input type="search" value={query} onChange={e=>filter(setQuery,e.target.value)} placeholder="Name, email or ID…"/></Field>
      <Field label="Role"><select value={role} onChange={e=>filter(setRole,e.target.value)}><option>All</option><option value="player">Player</option><option value="administrator">Administrator</option><option value="moderator">Moderator</option></select></Field>
      <Field label="Status"><select value={status} onChange={e=>filter(setStatus,e.target.value)}><option>All</option><option>Active</option><option>Banned</option></select></Field>
      <Field label="Social visibility"><select value={visibility} onChange={e=>filter(setVisibility,e.target.value)}><option>All</option><option>Visible</option><option>Hidden</option></select></Field>
      <Field label="Sort"><select value={sort} onChange={e=>filter(setSort,e.target.value)}><option>Newest</option><option>Oldest</option><option value="Name">Name A–Z</option><option>Name Z–A</option></select></Field>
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
          {(selectedState.data?.roles??[]).map(candidate=><label key={candidate}><input type="checkbox" checked={selected.roles.includes(candidate)} disabled={candidate==="administrator"&&selected.id===authUser?.id} onChange={async e=>{const enabled=e.target.checked;if(await confirmAction({title:"Change account role",objectName:selected.displayName,consequence:`${enabled?"Grant":"Revoke"} ${candidate} privileges?`,confirmLabel:"Confirm",danger:false}))void mutate({action:"set-role",userId:selected.id,role:candidate,enabled},"Account roles updated.");}}/>{candidate==="administrator"?"Administrator":"Moderator"}</label>)}
          <label><input type="checkbox" checked={!selected.socialHidden} onChange={e=>void mutate({action:"set-social-hidden",userId:selected.id,hidden:!e.target.checked},"Social visibility updated.")}/>Visible in social panel</label>
        </fieldset>
        <fieldset disabled={busy||selectedState.loading||selected.protected}><legend>Account access</legend>
          {selected.banned?<><p>Banned: {selected.banReason||"No reason recorded"}</p><ActionButton tone="secondary" onClick={async()=>{if(await confirmAction({title:"Unban account",objectName:selected.displayName,consequence:"Restore account access?",confirmLabel:"Unban",danger:false}))void mutate({action:"unban-user",userId:selected.id},"Account unbanned.");}}>Unban Account</ActionButton></>:<>
          <Field label="Ban reason"><textarea value={banReason} onChange={e=>setBanReason(e.target.value)} rows={3}/></Field><button className="bb-button bb-button--secondary" type="button" disabled={!banReason.trim()||selected.id===authUser?.id} onClick={async()=>{if(await confirmAction({title:"Ban account",objectName:selected.displayName,consequence:"Revoke account access and authenticated sessions?",confirmLabel:"Ban Account"}))void mutate({action:"ban-user",userId:selected.id,reason:banReason.trim()},"Account banned.");}}>Ban Account</button></>}
        </fieldset>
        <fieldset disabled={busy||selectedState.loading||(selected.protected&&selected.id!==authUser?.id)}><legend>Reset account data</legend>
          <Field label="Data to reset"><select value={scope} onChange={e=>setScope(e.target.value)}><option value="decks">Decks and draft</option><option value="history">Match history</option><option value="achievements">Achievements</option><option value="settings">Settings</option><option value="profile">Local profile</option><option value="all">All synced data</option></select></Field>
          <button type="button" className="bb-button bb-button--secondary" onClick={async()=>{if(await confirmAction({title:"Reset account data",objectName:selected.displayName,consequence:`Reset ${scope==="all"?"all synced account data":scope}?`,confirmLabel:"Reset Data"}))void mutate({action:"reset-user-data",userId:selected.id,scope},"Account data reset.");}}>Reset Data</button>
        </fieldset>
        <Link href={"/admin?tab=audit&resource="+encodeURIComponent(selected.id)}>Administrative history</Link>
        {!selected.protected&&<button type="button" className="bb-button bb-button--secondary" disabled={busy||selectedState.loading||selected.id===authUser?.id} onClick={async()=>{if(await confirmAction({title:"Delete account",objectName:selected.displayName,consequence:"Permanently delete this account and its associated data?",confirmLabel:"Delete Account"}))void mutate({action:"delete-user",userId:selected.id},"Account deleted.");}}>Delete Account</button>}
      </div>
    </AdminModal>}
  </section>;
}
