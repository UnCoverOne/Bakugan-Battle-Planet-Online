"use client";
import {useEffect,useRef,useState} from "react";
import {useSearchParams} from "next/navigation";
import {ScenarioEditor} from "./ScenarioEditor";
import {scenarioFromOpening} from "../../lib/testing/scenario-model";
import {validateScenarioConfig,type ScenarioConfig} from "../../lib/testing/scenario";
import {loadSavedScenarios,persistSavedScenario} from "../../lib/testing/browser-library";
import Link from "next/link";
import {useAppFields} from "../application/AppProvider";
import {useConfirmation} from "../application/ConfirmationProvider";
import {LoadingScreen} from "../application/LoadingScreen";
import {SystemState} from "../application/SystemState";
import {LucideIcon} from "../design-system/LucideIcon";
import {ReplayBattlefield} from "../replay/ReplayBattlefield";
import {createTestRecipe,readTestSession,writeTestSession,removeTestSession,type TestRecipe} from "../../lib/testing/session";
import {openTestSession,type TestWorkerPort} from "../../lib/testing/transport";
import type {TestOpening} from "../../lib/testing/opening";
import styles from "./TestingWorkspace.module.css";

type Launch={recipe:TestRecipe;expectedFingerprint?:string;attempt:number};
const back="/admin?tab=testing";
function freshRecipe(){return createTestRecipe(crypto.randomUUID(),crypto.randomUUID());}

export function TestingWorkspace({accountId}:{accountId:string}){
  const {authUser}=useAppFields(["authUser"]);
  const search=useSearchParams(),scenarioId=search.get("scenario"),newToken=search.get("new"),openToken=search.get("open");
  const entryKey=scenarioId?"saved:"+scenarioId+":"+(openToken??"direct"):newToken?"new:"+newToken:null;
  if(authUser?.id!==accountId||!authUser?.roles?.includes("administrator"))
    return <SystemState tone="denied" variant="viewport" title="Administrator access required" actions={<Link className="bb-button" href="/">Return to Home</Link>}/>;
  return <SessionWorkspace key={accountId+":"+(entryKey??"resume")} accountId={accountId} scenarioId={scenarioId} newScenario={Boolean(newToken)} entryKey={entryKey}/>;
}
function SessionWorkspace({accountId,scenarioId,newScenario,entryKey}:{accountId:string;scenarioId:string|null;newScenario:boolean;entryKey:string|null}){
  const confirmAction=useConfirmation();
  const [launch,setLaunch]=useState<Launch|null>(null),[opening,setOpening]=useState<TestOpening|null>(null);
  const [error,setError]=useState(""),[storageWarning,setStorageWarning]=useState(""),[busy,setBusy]=useState(true);
  const [viewer,setViewer]=useState("test-a"),[portalRoot,setPortalRoot]=useState<HTMLElement|null>(null);
  const backRef=useRef<HTMLAnchorElement>(null);
  const [setup,setSetup]=useState(false),[draft,setDraft]=useState<ScenarioConfig|null>(null),[draftSeed,setDraftSeed]=useState(""),[setupError,setSetupError]=useState(""),[saveNotice,setSaveNotice]=useState("");
  const savedRef=useRef<{id:string;revision:number}|null>(null);
  const sourceRef=useRef<string|undefined>(entryKey??undefined);
  const openNew=useRef(newScenario);
  const applied=useRef<TestOpening|null>(null);
  useEffect(()=>{
    backRef.current?.focus();
    try{
      if(entryKey&&(entryKey.length>200||!/^[a-zA-Z0-9:-]+$/.test(entryKey)))throw Error("Invalid scenario entry.");
      const recovery=readTestSession(window.sessionStorage,accountId);
      if(recovery.kind==="ready"&&(!entryKey||recovery.record.entryKey===entryKey)){
        const record=recovery.record;sourceRef.current=record.entryKey;
        savedRef.current=record.savedScenarioId&&record.savedRevision!==undefined?{id:record.savedScenarioId,revision:record.savedRevision}:null;
        openNew.current=newScenario&&!record.recipe.scenario;
        setLaunch({recipe:record.recipe,expectedFingerprint:record.fingerprint,attempt:0});return;
      }
      if(scenarioId){const record=loadSavedScenarios(accountId).find(r=>r.id===scenarioId);if(!record)throw Error("Saved scenario was not found.");savedRef.current={id:record.id,revision:record.updatedAt};setLaunch({recipe:createTestRecipe(crypto.randomUUID(),record.recipe.seed,record.recipe.scenario),attempt:0});return;}
      if(newScenario){setLaunch({recipe:freshRecipe(),attempt:0});return;}
      if(recovery.kind==="invalid"){setError(recovery.message);setBusy(false);return;}
      if(recovery.kind==="unavailable")setStorageWarning(recovery.message);
      setLaunch({recipe:freshRecipe(),attempt:0});
    }catch(cause){
      if(scenarioId){setError(cause instanceof Error?cause.message:"Saved scenario unavailable.");setBusy(false);return;}
      // Access to sessionStorage itself can throw in privacy-restricted browsers.
      try{setStorageWarning("Session storage is unavailable. This test will not be restored.");setLaunch({recipe:freshRecipe(),attempt:0});}
      catch{setError(cause instanceof Error?cause.message:"Unable to create a test session.");setBusy(false);}
    }
  },[accountId,scenarioId,newScenario,entryKey]);
  useEffect(()=>{
    if(!launch)return;
    const controller=new AbortController();
    setBusy(true);setError("");setSetupError("");
    const factory=()=>new Worker(new URL("../../lib/testing/session.worker.ts",import.meta.url),{type:"module"}) as unknown as TestWorkerPort;
    void openTestSession(factory,launch.recipe,controller.signal).then(result=>{
      if(controller.signal.aborted)return;
      if(launch.expectedFingerprint&&result.fingerprint!==launch.expectedFingerprint)throw new Error("The saved test opening no longer matches the current engine or catalogue. Start a new test to continue.");
      let persisted=false;
      try{persisted=writeTestSession(window.sessionStorage,accountId,{recipe:result.recipe,fingerprint:result.fingerprint,entryKey:sourceRef.current,savedScenarioId:savedRef.current?.id,savedRevision:savedRef.current?.revision});}catch{/* memory-only session */}
      setStorageWarning(persisted?"":"Session storage is unavailable. This test will not be restored.");
      applied.current=result;setOpening(result);setBusy(false);
      setDraft(result.recipe.scenario?structuredClone(result.recipe.scenario):scenarioFromOpening(result.match));setDraftSeed(result.recipe.seed);
      if(openNew.current){setSetup(true);openNew.current=false;}
    }).catch(cause=>{if(!controller.signal.aborted){const message=cause instanceof Error?cause.message:"Test session failed.";if(applied.current){setSetupError(message);setOpening(applied.current);setSetup(true);}else setError(message);setBusy(false);}});
    return()=>controller.abort();
  },[accountId,launch]);
  const retry=()=>{if(launch&&!busy){const recipe=applied.current?.recipe??launch.recipe;setBusy(true);setLaunch({recipe,expectedFingerprint:applied.current?.fingerprint??launch.expectedFingerprint,attempt:launch.attempt+1});}};
  const restart=async()=>{
    if(!await confirmAction({title:"Start a new test?",consequence:"Replace the local test session and any unapplied setup. Live matches and Training are not affected.",confirmLabel:"New test"}))return;
    try{
      // Do not delete the previous recovery record until the replacement opens successfully.
      setViewer("test-a");savedRef.current=null;setSaveNotice("");setSetup(false);openNew.current=true;setLaunch({recipe:freshRecipe(),attempt:(launch?.attempt??0)+1});setError("");setBusy(true);
    }catch(cause){setError(cause instanceof Error?cause.message:"New test could not be created.");}
  };
  const discard=async()=>{
    if(!await confirmAction({title:"Discard local test?",consequence:"Remove this account’s test recovery from this browser tab.",confirmLabel:"Discard"}))return;
    try{if(!removeTestSession(window.sessionStorage,accountId)){setStorageWarning("Could not remove local test recovery.");return;}}
    catch{setStorageWarning("Could not remove local test recovery.");return;}
    window.location.assign(back);
  };
  const dirty=Boolean(opening&&draft&&(draftSeed!==opening.recipe.seed||JSON.stringify(draft)!==JSON.stringify(opening.recipe.scenario??scenarioFromOpening(opening.match))));
  useEffect(()=>{if(!dirty)return;const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue="";};window.addEventListener("beforeunload",warn);return()=>window.removeEventListener("beforeunload",warn);},[dirty]);
  const revertSetup=()=>{if(!opening)return;setDraft(opening.recipe.scenario?structuredClone(opening.recipe.scenario):scenarioFromOpening(opening.match));setDraftSeed(opening.recipe.seed);setSetupError("");setSaveNotice("");};
  const applySetup=()=>{
    if(!draft||busy)return;
    try{const config=validateScenarioConfig(draft),recipe=createTestRecipe(opening?.recipe.sessionId??crypto.randomUUID(),draftSeed,config);
      setBusy(true);setSetupError("");setSaveNotice("");setLaunch({recipe,attempt:(launch?.attempt??0)+1});}
    catch(cause){setSetupError(cause instanceof Error?cause.message:"Invalid scenario setup.");}
  };
  const save=(now:number,copy=false)=>{
    if(!opening?.recipe.scenario||busy||dirty)return;
    try{
      const previous=copy?null:savedRef.current,id=previous?.id??crypto.randomUUID(),updatedAt=Math.max(now,(previous?.revision??0)+1);
      persistSavedScenario(accountId,{id,recipe:opening.recipe,updatedAt},previous?.revision);
      savedRef.current={id,revision:updatedAt};
      let recovered=false;
      try{recovered=writeTestSession(window.sessionStorage,accountId,{recipe:opening.recipe,fingerprint:opening.fingerprint,entryKey:sourceRef.current,savedScenarioId:id,savedRevision:updatedAt});}catch{/* library is still saved */}
      setStorageWarning(recovered?"":"Scenario saved, but current session recovery is unavailable.");
      setSaveNotice("Scenario saved.");
    }catch(cause){setSaveNotice(cause instanceof Error?cause.message:"Scenario could not be saved.");}
  };
  const closeSetup=()=>{setSetup(false);requestAnimationFrame(()=>document.querySelector<HTMLElement>('[data-testing-workspace] button[aria-label="Scenario setup"]')?.focus());};
  return <section className={styles.workspace} data-setup-open={setup||undefined} data-testing-workspace aria-label="Gameplay testing workspace">
    <header className={styles.header}>
      <Link ref={backRef} href={back} className={styles.iconButton} aria-label="Return to Testing" title="Return to Testing" onClick={async e=>{if(!dirty)return;e.preventDefault();if(await confirmAction({title:"Leave setup?",consequence:"Unapplied setup changes will be lost.",confirmLabel:"Leave"}))window.location.assign(back);}}><LucideIcon name="arrow-left"/></Link>
      <h1>{opening?.recipe.scenario?.name??"Standard match"}</h1>
      <button type="button" className={styles.iconButton} disabled={busy||!opening} aria-label="Scenario setup" title="Scenario setup" aria-expanded={setup} onClick={()=>setup?closeSetup():setSetup(true)}><LucideIcon name="sliders-horizontal"/></button>
      <button type="button" className={styles.iconButton} disabled={busy||!opening?.recipe.scenario||dirty} aria-label="Save scenario" title="Save scenario" onClick={()=>save(Date.now())}><LucideIcon name="download"/></button>
      <button type="button" className={styles.iconButton} disabled={busy||!opening||dirty} aria-label="Reset test opening" title="Reset test opening" onClick={retry}><LucideIcon name="refresh-cw"/></button>
      <button type="button" className={styles.iconButton} disabled={busy||!opening} aria-label="Switch player perspective" title={viewer==="test-a"?"Viewing Player A — switch to B":"Viewing Player B — switch to A"} aria-pressed={viewer==="test-b"} onClick={()=>setViewer(current=>current==="test-a"?"test-b":"test-a")}><LucideIcon name="arrow-down-up"/></button>
      <details className={styles.more}><summary className={styles.iconButton} aria-label="Test actions" title="Test actions"><LucideIcon name="ellipsis"/></summary><div><button type="button" disabled={busy||!opening?.recipe.scenario||dirty} onClick={()=>save(Date.now(),true)}>Save a copy</button><button type="button" disabled={busy||!opening} onClick={()=>void restart()}>New test</button><button type="button" disabled={busy} onClick={()=>void discard()}>Discard test</button></div></details>
    </header>
    <div className={styles.board} ref={setPortalRoot} aria-busy={busy} data-test-session={opening?.recipe.sessionId} data-test-fingerprint={opening?.fingerprint} data-test-perspective={viewer}>
      {opening&&portalRoot&&<ReplayBattlefield match={opening.match} playerId={viewer} playbackRate={1} observedAt={opening.clock} paused={false} presentationEpoch={launch?.attempt??0} portalRoot={portalRoot} snapshotLabel="Test" containerLayout authoredCheckpoint={Boolean(opening.recipe.scenario)}/>}
      {busy&&!opening&&<div className={styles.state}><LoadingScreen variant="section" label="Preparing test session…"/></div>}
      {!busy&&error&&<div className={styles.state}><SystemState variant="section" tone="error" title="Test unavailable" description={error} actions={<>{launch&&<button type="button" className="bb-button" onClick={retry}>Retry</button>}<button type="button" className="bb-button bb-button--primary" onClick={()=>void restart()}>New test</button></>}/></div>}
    </div>
    {setup&&draft&&<ScenarioEditor value={draft} seed={draftSeed} busy={busy} dirty={dirty} error={setupError} onChange={v=>{setDraft(v);setSetupError("");setSaveNotice("");}} onSeed={v=>{setDraftSeed(v);setSetupError("");setSaveNotice("");}} onApply={applySetup} onRevert={revertSetup} onClose={closeSetup}/>}
    <footer className={styles.footer}><span>{dirty?"Unapplied setup":busy?"Applying setup…":"Opening preview · Read-only"}</span>{opening&&<span className={styles.seed} title={opening.recipe.seed} aria-label={"Seed "+opening.recipe.seed}>Seed {opening.recipe.seed.slice(0,8)}</span>}</footer>
    {saveNotice&&<p className={styles.warning} role="status">{saveNotice}</p>}
    {storageWarning&&<p className={styles.warning} role="status">{storageWarning}</p>}
  </section>;
}
