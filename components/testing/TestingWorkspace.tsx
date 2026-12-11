"use client";
import {useEffect,useRef,useState} from "react";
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
  if(authUser?.id!==accountId||!authUser?.roles?.includes("administrator"))
    return <SystemState tone="denied" variant="viewport" title="Administrator access required" actions={<Link className="bb-button" href="/">Return to Home</Link>}/>;
  return <SessionWorkspace key={accountId} accountId={accountId}/>;
}
function SessionWorkspace({accountId}:{accountId:string}){
  const confirmAction=useConfirmation();
  const [launch,setLaunch]=useState<Launch|null>(null),[opening,setOpening]=useState<TestOpening|null>(null);
  const [error,setError]=useState(""),[storageWarning,setStorageWarning]=useState(""),[busy,setBusy]=useState(true);
  const [viewer,setViewer]=useState("test-a"),[portalRoot,setPortalRoot]=useState<HTMLElement|null>(null);
  const backRef=useRef<HTMLAnchorElement>(null);
  useEffect(()=>{
    backRef.current?.focus();
    try{
      const recovery=readTestSession(window.sessionStorage,accountId);
      if(recovery.kind==="invalid"){setError(recovery.message);setBusy(false);return;}
      if(recovery.kind==="unavailable")setStorageWarning(recovery.message);
      if(recovery.kind==="ready"){setLaunch({recipe:recovery.record.recipe,expectedFingerprint:recovery.record.fingerprint,attempt:0});return;}
      setLaunch({recipe:freshRecipe(),attempt:0});
    }catch(cause){
      // Access to sessionStorage itself can throw in privacy-restricted browsers.
      try{setStorageWarning("Session storage is unavailable. This test will not be restored.");setLaunch({recipe:freshRecipe(),attempt:0});}
      catch{setError(cause instanceof Error?cause.message:"Unable to create a test session.");setBusy(false);}
    }
  },[accountId]);
  useEffect(()=>{
    if(!launch)return;
    const controller=new AbortController();
    setBusy(true);setError("");setOpening(null);
    const factory=()=>new Worker(new URL("../../lib/testing/session.worker.ts",import.meta.url),{type:"module"}) as unknown as TestWorkerPort;
    void openTestSession(factory,launch.recipe,controller.signal).then(result=>{
      if(controller.signal.aborted)return;
      if(launch.expectedFingerprint&&result.fingerprint!==launch.expectedFingerprint)throw new Error("The saved test opening no longer matches the current engine or catalogue. Start a new test to continue.");
      let persisted=false;
      try{persisted=writeTestSession(window.sessionStorage,accountId,{recipe:result.recipe,fingerprint:result.fingerprint});}catch{/* memory-only session */}
      setStorageWarning(persisted?"":"Session storage is unavailable. This test will not be restored.");
      setOpening(result);setBusy(false);
    }).catch(cause=>{if(!controller.signal.aborted){setError(cause instanceof Error?cause.message:"Test session failed.");setBusy(false);}});
    return()=>controller.abort();
  },[accountId,launch]);
  const retry=()=>{if(launch&&!busy){setBusy(true);setLaunch({...launch,expectedFingerprint:opening?.fingerprint??launch.expectedFingerprint,attempt:launch.attempt+1});}};
  const restart=async()=>{
    if(!await confirmAction({title:"Start a new test?",consequence:"Replace the local test session. Live matches and Training are not affected.",confirmLabel:"New test"}))return;
    try{
      // Do not delete the previous recovery record until the replacement opens successfully.
      setViewer("test-a");setLaunch({recipe:freshRecipe(),attempt:(launch?.attempt??0)+1});setError("");setBusy(true);
    }catch(cause){setError(cause instanceof Error?cause.message:"New test could not be created.");}
  };
  const discard=async()=>{
    if(!await confirmAction({title:"Discard local test?",consequence:"Remove this account’s test recovery from this browser tab.",confirmLabel:"Discard"}))return;
    try{if(!removeTestSession(window.sessionStorage,accountId)){setStorageWarning("Could not remove local test recovery.");return;}}
    catch{setStorageWarning("Could not remove local test recovery.");return;}
    window.location.assign(back);
  };
  return <section className={styles.workspace} data-testing-workspace aria-label="Gameplay testing workspace">
    <header className={styles.header}>
      <Link ref={backRef} href={back} className={styles.iconButton} aria-label="Return to Testing" title="Return to Testing"><LucideIcon name="arrow-left"/></Link>
      <h1>Standard match</h1>
      <button type="button" className={styles.iconButton} disabled={busy||!opening} aria-label="Reset test opening" title="Reset test opening" onClick={retry}><LucideIcon name="refresh-cw"/></button>
      <button type="button" className={styles.iconButton} disabled={busy||!opening} aria-label="Switch player perspective" title={viewer==="test-a"?"Viewing Player A — switch to B":"Viewing Player B — switch to A"} aria-pressed={viewer==="test-b"} onClick={()=>setViewer(current=>current==="test-a"?"test-b":"test-a")}><LucideIcon name="arrow-down-up"/></button>
      <button type="button" className={styles.iconButton} disabled={busy||!opening} aria-label="New test" title="New test" onClick={()=>void restart()}><LucideIcon name="plus"/></button>
      <button type="button" className={styles.iconButton} disabled={busy} aria-label="Discard test" title="Discard test" onClick={()=>void discard()}><LucideIcon name="trash-2"/></button>
    </header>
    <div className={styles.board} ref={setPortalRoot} aria-busy={busy} data-test-session={opening?.recipe.sessionId} data-test-fingerprint={opening?.fingerprint} data-test-perspective={viewer}>
      {opening&&portalRoot&&<ReplayBattlefield match={opening.match} playerId={viewer} playbackRate={1} observedAt={opening.clock} paused={false} presentationEpoch={launch?.attempt??0} portalRoot={portalRoot} snapshotLabel="Test" containerLayout/>}
      {busy&&<div className={styles.state}><LoadingScreen variant="section" label="Preparing test session…"/></div>}
      {!busy&&error&&<div className={styles.state}><SystemState variant="section" tone="error" title="Test unavailable" description={error} actions={<>{launch&&<button type="button" className="bb-button" onClick={retry}>Retry</button>}<button type="button" className="bb-button bb-button--primary" onClick={()=>void restart()}>New test</button></>}/></div>}
    </div>
    <footer className={styles.footer}><span>Opening preview · Read-only</span>{opening&&<span className={styles.seed} title={opening.recipe.seed} aria-label={"Seed "+opening.recipe.seed}>Seed {opening.recipe.seed.slice(0,8)}</span>}</footer>
    {storageWarning&&<p className={styles.warning} role="status">{storageWarning}</p>}
  </section>;
}
