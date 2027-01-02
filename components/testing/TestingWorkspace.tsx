"use client";
import {lazy,Suspense,useCallback,useEffect,useId,useRef,useState,type CSSProperties} from "react";
import {createTestingCatalogue,TestingCatalogueProvider,type TestingCatalogue} from "./TestingCatalogueContext";
import {fetchPublishedCatalogue} from "../../lib/card-publication-client";
import {resolveTestContext,type TestContextTarget,type TestEditorTarget} from "./testContextTarget";
import {scenarioMatrixPreview,editScenarioMatrix} from "./scenarioMatrixEditing";
import {retireTestingHandoff} from "../../lib/testing/testing-handoff-storage";
import {registerDisplayedTestRules} from "../../lib/rules/isolated-definitions";
import {PresentationRecording} from "./PresentationRecording";
import type {AnalyzeTest,PresentationOptions,SimulateTest} from "./TestAdvancedDiagnostics";
import type {TestAssertion} from "../../lib/testing/assertions";
import {hitTestBreakpoint,REJECTION_LIMIT,TestCommandRejected,type TestRejection} from "../../lib/testing/diagnostics";
import type {TraceBoundary} from "../../lib/engine/execution-trace";
import {historyChildren,type TestActor,type TestHistory} from "../../lib/testing/history";
import type {TestIntent,TestRuntimeView} from "../../lib/testing/timeline";
import type {GameCommand} from "../../lib/engine/types";
import type {TestSeat} from "../../lib/testing/ai";
import {TEST_HISTORY_LIMIT} from "../../lib/testing/history";
import {isCompletedSeriesResult} from "../../lib/match-result-navigation";
import {TestAiControls} from "./TestAiControls";
import {TestingWindow} from "./TestingWindow";
import {TestBattlefieldBoundary} from "./TestBattlefieldBoundary";
import {useSearchParams} from "next/navigation";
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
import {createTestRecipe,readTestSession,writeTestSession,removeTestSession,testRecipeTitle,loadDraftValidation} from "../../lib/testing/browser-session";
import type {TestDraftPreset,TestRecipe} from "../../lib/testing/session-core";
import {openTestSession,simulateTestGames,type TestWorkerPort,type TestRuntimeHandle} from "../../lib/testing/transport";
import type {TestOpening} from "../../lib/testing/opening";
import styles from "./TestingWorkspace.module.css";

const TestContextMenu=lazy(()=>import("./TestContextMenu").then(entry=>({default:entry.TestContextMenu})));
const DraftPresetPanel=lazy(()=>import("./DraftPresetPanel").then(module=>({default:module.DraftPresetPanel})));
const TestMatrixEditor=lazy(()=>import("./TestMatrixEditor").then(module=>({default:module.TestMatrixEditor})));
const TestEditorLauncher=lazy(()=>import("./TestEditorLauncher").then(module=>({default:module.TestEditorLauncher})));
const TestTimelinePanel=lazy(()=>import("./TestTimelinePanel").then(module=>({default:module.TestTimelinePanel})));
const ScenarioEditor=lazy(()=>import("./ScenarioEditor").then(module=>({default:module.ScenarioEditor})));
const TestStateEditor=lazy(()=>import("./TestStateEditor").then(module=>({default:module.TestStateEditor})));
const TestDiagnosticsPanel=lazy(()=>import("./TestDiagnosticsPanel").then(module=>({default:module.TestDiagnosticsPanel})));

type Launch={recipe:TestRecipe;expectedFingerprint?:string;history?:TestHistory;assertions?:TestAssertion[];attempt:number};
const back="/admin?tab=testing";
const makeTestWorker=()=>new Worker(new URL("../../lib/testing/session.worker.ts",import.meta.url),{type:"module"}) as unknown as TestWorkerPort;
function freshRecipe(){return createTestRecipe(crypto.randomUUID(),crypto.randomUUID());}

export function TestingWorkspace({accountId}:{accountId:string}){
  const {authUser}=useAppFields(["authUser"]);
  const search=useSearchParams(),scenarioId=search.get("scenario"),newToken=search.get("new"),openToken=search.get("open"),handoff=search.get("handoff");
  const entryKey=handoff!==null?"handoff:"+handoff:scenarioId?"saved:"+scenarioId+":"+(openToken??"direct"):newToken?"new:"+newToken:null;
  if(authUser?.id!==accountId||!authUser?.roles?.includes("administrator"))
    return <SystemState tone="denied" variant="viewport" title="Administrator access required" actions={<Link className="bb-button" href="/">Return to Home</Link>}/>;
  return <SessionWorkspace key={accountId+":"+(entryKey??"resume")} accountId={accountId} scenarioId={scenarioId} newScenario={Boolean(newToken)} entryKey={entryKey} handoff={handoff}/>;
}
function SessionWorkspace({accountId,scenarioId,newScenario,entryKey,handoff}:{accountId:string;scenarioId:string|null;newScenario:boolean;entryKey:string|null;handoff:string|null}){
  const confirmAction=useConfirmation();
  const catalogueWarningDescriptionId=useId();
  const [launch,setLaunch]=useState<Launch|null>(null),[opening,setOpening]=useState<TestOpening|null>(null);
  const [catalogue,setCatalogue]=useState<TestingCatalogue>(),[catalogueWarnings,setCatalogueWarnings]=useState<string[]>([]);
  const [error,setError]=useState(""),[storageWarning,setStorageWarning]=useState(""),[busy,setBusy]=useState(true);
  const [viewer,setViewer]=useState<"test-a"|"test-b">("test-a"),[portalRoot,setPortalRoot]=useState<HTMLElement|null>(null);
  const backRef=useRef<HTMLAnchorElement>(null);
  const [setup,setSetup]=useState(false),[draft,setDraft]=useState<ScenarioConfig|null>(null),[draftSeed,setDraftSeed]=useState(""),[setupError,setSetupError]=useState(""),[saveNotice,setSaveNotice]=useState("");
  const savedRef=useRef<{id:string;revision:number}|null>(null);
  const sourceRef=useRef<string|undefined>(entryKey??undefined);
  const openNew=useRef(newScenario);
  const pendingHandoff=useRef(handoff);
  const applied=useRef<TestOpening|null>(null),runtime=useRef<TestRuntimeHandle|null>(null),currentView=useRef<TestRuntimeView|null>(null),inFlight=useRef(false);
  const [view,setView]=useState<TestRuntimeView|null>(null),[operating,setOperating]=useState(false),[workerLost,setWorkerLost]=useState(false),[executionError,setExecutionError]=useState("");
  const [panel,setPanel]=useState<"timeline"|"diagnostics"|"editor"|"ai"|"session"|null>(null),[selectedCard,setSelectedCard]=useState(""),[playing,setPlaying]=useState(false),[rate,setRate]=useState(1),[blocking,setBlocking]=useState(false),[epoch,setEpoch]=useState(0);
 const press=useRef<{timer:number;x:number;y:number}|null>(null);
 const [context,setContext]=useState<{x:number;y:number;target:TestContextTarget}|null>(null);
 const [matrixEditing,setMatrixEditing]=useState(false),[matrixRegion,setMatrixRegion]=useState<HTMLElement|null>(null);
 const interventionPending=useRef(false);
 const [editorContext,setEditorContext]=useState<TestEditorTarget|null>(null);
  const [aiSeats,setAiSeats]=useState<TestSeat[]>([]),[aiPaused,setAiPaused]=useState(true),[aiMessage,setAiMessage]=useState(""),[aiWaitRevision,setAiWaitRevision]=useState<number>();
  const aiGeneration=useRef(0);
  const pauseAi=useCallback(()=>{aiGeneration.current++;setAiPaused(true);},[]);
  const [presentationFailure,setPresentationFailure]=useState("");
  const presentationFailed=useRef(false);
  const recoverPresentation=useCallback(()=>{presentationFailed.current=false;setPresentationFailure("");setBlocking(false);setEpoch(e=>e+1);},[]);
  const handlePresentationFailure=useCallback((message:string)=>{presentationFailed.current=true;setPresentationFailure(message);setPlaying(false);setBlocking(false);pauseAi();setContext(null);setMatrixEditing(false);},[pauseAi]);
  const [rejections,setRejections]=useState<TestRejection[]>([]);
  const [breakpoints,setBreakpoints]=useState<TraceBoundary[]>([]);
  const [stoppedAt,setStoppedAt]=useState<TraceBoundary>();
  const diagnosticsButton=useRef<HTMLButtonElement>(null);
  const activeBreakpoints=useRef<TraceBoundary[]>([]);
  const [assertions,setAssertions]=useState<TestAssertion[]>([]);
  const storedAssertions=useRef<TestAssertion[]>([]);
  const [recording]=useState(()=>new PresentationRecording());
  const [presentation,setPresentation]=useState<PresentationOptions>({width:0,reduced:false,paused:false});
  const [cancelPresentation,setCancelPresentation]=useState(0);
  const displayRules=useRef<()=>void>(undefined);
  useEffect(()=>()=>{runtime.current?.close();runtime.current=null;displayRules.current?.();},[]);
  const persist=useCallback((root:TestOpening,next:TestRuntimeView)=>{
    let persisted=false;
    try{persisted=writeTestSession(window.sessionStorage,accountId,{recipe:root.recipe,fingerprint:root.fingerprint,history:next.history,assertions:storedAssertions.current,entryKey:sourceRef.current,savedScenarioId:savedRef.current?.id,savedRevision:savedRef.current?.revision});}catch{/* memory-only session */}
    if(persisted&&pendingHandoff.current!==null){
      try{
        retireTestingHandoff(window.sessionStorage,accountId,pendingHandoff.current);
        pendingHandoff.current=null;
      }catch{/* the recovered session takes precedence over the handoff */}
    }
    setStorageWarning(persisted?"":"Session storage is unavailable. This test will not be restored.");
    return persisted;
  },[accountId]);
  useEffect(()=>{
    backRef.current?.focus();
    let cancelled=false;
    const initialize=async()=>{
    try{
      if(entryKey&&(entryKey.length>200||!/^[a-zA-Z0-9:-]+$/.test(entryKey)))throw Error("Invalid scenario entry.");
      const recovery=await readTestSession(window.sessionStorage,accountId);
      if(cancelled)return;
      if(recovery.kind==="ready"&&(!entryKey||recovery.record.entryKey===entryKey)){
        const record=recovery.record;sourceRef.current=record.entryKey;
        savedRef.current=record.savedScenarioId&&record.savedRevision!==undefined?{id:record.savedScenarioId,revision:record.savedRevision}:null;
        openNew.current=newScenario&&!record.recipe.scenario;
        setLaunch({recipe:record.recipe,expectedFingerprint:record.fingerprint,history:record.history,assertions:record.assertions,attempt:0});return;
      }
      if(handoff!==null){
        const {readTestingHandoff}=await import("../../lib/testing/testing-handoff");
        const source=readTestingHandoff(window.sessionStorage,accountId,handoff,Date.now());
        if("draft" in source)await loadDraftValidation();
        if(cancelled)return;
        const recipe=createTestRecipe(crypto.randomUUID(),crypto.randomUUID(),undefined,
          "draft" in source?{drafts:{cards:[source.draft,...(source.companions??[])],focus:source.draft.card.id}}:{replay:source.replay});
        setLaunch({recipe,attempt:0});return;
      }
      if(scenarioId){const record=loadSavedScenarios(accountId).find(r=>r.id===scenarioId);if(!record)throw Error("Saved scenario was not found.");savedRef.current={id:record.id,revision:record.updatedAt};setLaunch({recipe:createTestRecipe(crypto.randomUUID(),record.recipe.seed,record.recipe.scenario),attempt:0});return;}
      if(newScenario){setLaunch({recipe:freshRecipe(),attempt:0});return;}
      if(recovery.kind==="invalid"){setError(recovery.message);setBusy(false);return;}
      if(recovery.kind==="unavailable")setStorageWarning(recovery.message);
      setLaunch({recipe:freshRecipe(),attempt:0});
    }catch(cause){
      if(cancelled)return;
      if(scenarioId||handoff!==null){setError(cause instanceof Error?cause.message:"Saved scenario unavailable.");setBusy(false);return;}
      // Access to sessionStorage itself can throw in privacy-restricted browsers.
      try{setStorageWarning("Session storage is unavailable. This test will not be restored.");setLaunch({recipe:freshRecipe(),attempt:0});}
      catch{setError(cause instanceof Error?cause.message:"Unable to create a test session.");setBusy(false);}
    }
    };
    void initialize();
    return()=>{cancelled=true;};
  },[accountId,scenarioId,newScenario,entryKey,handoff]);
  useEffect(()=>{
    if(!launch)return;
    const controller=new AbortController();let installed=false;
    setBusy(true);setError("");setSetupError("");setExecutionError("");setPlaying(false);pauseAi();setAiSeats([]);setAiMessage("");setAiWaitRevision(undefined);
    const open=async()=>{
      // Fetch once for new sessions; recovery and simulations keep the same rules.
      let recipe=launch.recipe;
      if(!recipe.replay&&!recipe.publications&&!launch.expectedFingerprint){
        recipe={...recipe,publications:await fetchPublishedCatalogue(controller.signal)};
      }
      let warnings:string[]=[];
      if(!recipe.replay&&recipe.catalogueDrafts===undefined&&launch.expectedFingerprint)warnings.push("This saved test predates the testing catalogue. Use Refresh testing catalogue to load drafts.");
      if(!recipe.replay&&recipe.catalogueDrafts===undefined&&!launch.expectedFingerprint){
        const {fetchTestingCatalogue}=await import("../../lib/card-testing-catalogue-client");
        const captured=await fetchTestingCatalogue(accountId,controller.signal);
        recipe={...recipe,catalogueDrafts:captured.drafts};warnings=captured.warnings;
      }
      const checkpoint=recipe.replay?await (await import("../../lib/replay-testing-client")).readReplayTestingSource(recipe.replay,accountId,controller.signal):undefined;
      const verified=recipe.drafts||recipe.catalogueDrafts!==undefined?(await loadDraftValidation()).testRecipeRuntime(recipe):undefined;
      const handle=await openTestSession(makeTestWorker,recipe,controller.signal,undefined,{history:launch.history,expectedFingerprint:launch.expectedFingerprint,checkpoint});
      return {handle,verified,warnings};
    };
    void open().then(({handle,verified,warnings})=>{
      if(controller.signal.aborted){handle.close();return;}
      installed=true;runtime.current?.close();runtime.current=handle;
      displayRules.current?.();
      displayRules.current=verified?registerDisplayedTestRules(handle.opening.recipe.sessionId,verified.definitions):undefined;
      const result=handle.opening,next=handle.view;
       setCatalogue(createTestingCatalogue(result.recipe,verified?.cards));setCatalogueWarnings(warnings);
      applied.current=result;currentView.current=next;setOpening(result);setView(next);setWorkerLost(false);setBusy(false);setBlocking(false);setMatrixEditing(false);setContext(null);setEditorContext(null);recoverPresentation();
      setRejections([]);setStoppedAt(undefined);
      storedAssertions.current=launch.assertions??[];setAssertions(storedAssertions.current);
      recording.clear();
      persist(result,next);
      setDraft(result.recipe.drafts||result.recipe.replay?null:result.recipe.scenario?structuredClone(result.recipe.scenario):scenarioFromOpening(result.match));
      setDraftSeed(result.recipe.seed);
      if(openNew.current){setSetup(true);setPanel(null);openNew.current=false;}
    }).catch(cause=>{if(!controller.signal.aborted){const message=cause instanceof Error?cause.message:"Test session failed.";if(applied.current){setSetupError(message);setExecutionError(message);setWorkerLost(Boolean(runtime.current?.isClosed()));setOpening(applied.current);if(!launch.history)setSetup(true);}else setError(message);setBusy(false);}});
    return()=>{if(!installed)controller.abort();};
  },[launch,persist,accountId,recording,pauseAi,recoverPresentation]);
  // Planning and execution share one single-flight lease. Pause invalidates
  // a pending plan before it can enter the authoritative command journal.
  const operate=useCallback(async(request:TestIntent|{type:"ai";seats:TestSeat[]},playback=false,propagateFailure=false)=>{
    const handle=runtime.current,previous=currentView.current,root=applied.current;
    const ai=request.type==="ai",generation=aiGeneration.current;
    if(inFlight.current||!handle||!previous||!root||(ai&&interventionPending.current))return false;
    if(handle.isClosed()){setWorkerLost(true);setPlaying(false);pauseAi();return false;}
    inFlight.current=true;setOperating(true);setExecutionError("");
    try{
      let intent:TestIntent;
      if(request.type==="ai"){
        setAiMessage("Thinking…");
        const answer=await handle.analyze({kind:"ai-next",seats:request.seats},previous.revision);
        if(runtime.current!==handle||generation!==aiGeneration.current)return false;
        if(answer.kind!=="ai-next")throw Error("Invalid AI decision response.");
        const decision=answer.decision;
        if(!decision){
          if(request.seats.length===2)throw Error("Neither bot has a legal planned action. Inspect diagnostics or continue manually.");
          setAiWaitRevision(previous.revision);setAiMessage("Waiting for a manual action or supported transition.");return false;
        }
        if(!decision.command)throw Error("Cubbo Bot has no command for the active decision. Inspect diagnostics or continue manually.");
        if(decision.actor!=="system"&&!request.seats.includes(decision.actor))throw Error("AI attempted to control a manual player.");
        intent={type:"command",actor:decision.actor,command:decision.command};
      }else intent=request;
      const next=await handle.operate(intent,previous.revision);
      if(runtime.current!==handle)return false;
      if(presentationFailed.current&&(intent.type==="seek"||intent.type==="intervene"))recoverPresentation();
      else if(intent.type==="intervene"||(intent.type==="seek"&&next.history.cursor!==previous.history.cursor&&next.history.nodes[next.history.cursor-1]?.parent!==previous.history.cursor)){setBlocking(false);setEpoch(e=>e+1);}
      currentView.current=next;setView(next);persist(root,next);
      if(intent.type==="command"||intent.type==="seek"||intent.type==="intervene"){
        const hit=playback||ai?hitTestBreakpoint(next.diagnostics?.trace,activeBreakpoints.current):undefined;
        setStoppedAt(hit);
        if(hit){setPlaying(false);pauseAi();}
      }
      if(intent.type==="command"||intent.type==="seek"||intent.type==="intervene")setSelectedCard("");
      if(ai&&intent.type==="command")setAiMessage((intent.actor==="system"?"System":intent.actor==="test-a"?"Player 1":"Player 2")+" · "+intent.command.type.toLowerCase().replaceAll("_"," "));
      if(next.frame.fault){setPlaying(false);pauseAi();}
      else if(isCompletedSeriesResult(next.frame.match)||next.history.nodes.length>=TEST_HISTORY_LIMIT)pauseAi();
      return true;
    }catch(cause){
      if(runtime.current===handle){
        if(cause instanceof TestCommandRejected)setRejections(attempts=>[...attempts,cause.diagnostic].slice(-REJECTION_LIMIT));
        setExecutionError(cause instanceof Error?cause.message:"Test operation failed.");setPlaying(false);if(request.type!=="intervene"||handle.isClosed())pauseAi();if(ai)setAiMessage("AI stopped — inspect the error or continue manually.");setWorkerLost(handle.isClosed());
      }
      if(propagateFailure)throw cause;
      return false;
    }finally{inFlight.current=false;if(runtime.current===handle)setOperating(false);}
  },[persist,pauseAi,recoverPresentation]);
  const analyze=useCallback<AnalyzeTest>(async query=>{
    const handle=runtime.current,previous=currentView.current;
    if(inFlight.current||!handle||!previous||handle.isClosed())throw Error("The test worker is busy or unavailable.");
    inFlight.current=true;setOperating(true);
    try{
      const answer=await handle.analyze(query,previous.revision);
      if(runtime.current!==handle)throw Error("The test session changed.");
      return answer;
    }finally{
      inFlight.current=false;
      if(runtime.current===handle){setOperating(false);setWorkerLost(handle.isClosed());}
    }
  },[]);
  const simulate=useCallback<SimulateTest>((options,signal,report)=>{
    const source=applied.current;
    if(!source)throw Error("Open a test session before simulating.");
    const checkpoint=source.recipe.replay?{match:source.match,clock:source.clock,fingerprint:source.fingerprint}:undefined;
    return simulateTestGames(makeTestWorker,source.recipe,options,signal,report,checkpoint);
  },[]);
  const saveAssertions=(items:TestAssertion[])=>{
    storedAssertions.current=items;setAssertions(items);
    if(applied.current&&currentView.current)persist(applied.current,currentView.current);
  };
  const exportRegression=async(sourceCode:boolean,includeCheckpoint:boolean)=>{
    const source=applied.current,snapshot=currentView.current;
    if(!source||!snapshot)return;
    const containsPrivateSource=Boolean(includeCheckpoint&&source.recipe.replay);
    if(containsPrivateSource&&!await confirmAction({title:"Include private replay data?",consequence:"This file includes both players’ private cards, deck order and recorded identities.",confirmLabel:"Include checkpoint"}))return;
    if(applied.current!==source||currentView.current!==snapshot)return;
    try{
      const {regressionTestSource,validateTestRegression}=await import("../../lib/testing/regression-model");
      if(applied.current!==source||currentView.current!==snapshot)return;
      const regression=validateTestRegression({schema:1,recipe:source.recipe,fingerprint:source.fingerprint,history:snapshot.history,
        assertions:storedAssertions.current,checkpoint:containsPrivateSource?{match:source.match,clock:source.clock,fingerprint:source.fingerprint}:undefined});
      const contents=sourceCode?regressionTestSource(regression):JSON.stringify(regression,null,2);
      const url=URL.createObjectURL(new Blob([contents],{type:sourceCode?"text/plain":"application/json"}));
      const link=document.createElement("a");link.href=url;link.download=sourceCode?"gameplay-regression.test.ts":"gameplay-regression.json";link.click();
      window.setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch(cause){setExecutionError(cause instanceof Error?cause.message:"Regression export failed.");}
  };
  const retry=()=>{
    if(!launch||busy||operating)return;
    pauseAi();
    if(view&&!workerLost){setPlaying(false);void operate({type:"seek",node:0});return;}
    setBusy(true);setLaunch({recipe:applied.current?.recipe??launch.recipe,expectedFingerprint:applied.current?.fingerprint??launch.expectedFingerprint,history:currentView.current?.history??launch.history,assertions:applied.current?storedAssertions.current:launch.assertions,attempt:launch.attempt+1});
  };
  useEffect(()=>{
    if(!playing||!view||busy||operating||blocking||workerLost||setup||presentation.paused||presentationFailure)return;
    const children=historyChildren(view.history);
    if(children.length!==1){setPlaying(false);if(children.length>1)setPanel("timeline");return;}
    const timer=window.setTimeout(()=>void operate({type:"seek",node:children[0].id},true),Math.round(600/rate));
    return()=>window.clearTimeout(timer);
  },[playing,view,busy,operating,blocking,workerLost,setup,presentation.paused,presentationFailure,rate,operate]);
  const restart=async()=>{
    if(!await confirmAction({title:"Start a new test?",consequence:"Replace the local test session and any unapplied setup. Live matches and Training are not affected.",confirmLabel:"New test"}))return;
    pauseAi();
    try{
      // Do not delete the previous recovery record until the replacement opens successfully.
      setViewer("test-a");savedRef.current=null;setSaveNotice("");setSetup(false);setPanel(null);setPlaying(false);openNew.current=true;setLaunch({recipe:freshRecipe(),attempt:(launch?.attempt??0)+1});setError("");setBusy(true);
    }catch(cause){setError(cause instanceof Error?cause.message:"New test could not be created.");}
  };
  const discard=async()=>{
    if(!await confirmAction({title:"Discard local test?",consequence:"Remove this account’s test recovery from this browser tab.",confirmLabel:"Discard"}))return;
    pauseAi();
    try{
      if(pendingHandoff.current!==null)retireTestingHandoff(window.sessionStorage,accountId,pendingHandoff.current);
      if(!removeTestSession(window.sessionStorage,accountId)){setStorageWarning("Could not remove local test recovery.");return;}
    }
    catch{setStorageWarning("Could not remove local test recovery.");return;}
    window.location.assign(back);
  };
  const dirty=Boolean(opening&&draft&&(draftSeed!==opening.recipe.seed||JSON.stringify(draft)!==JSON.stringify(opening.recipe.scenario??scenarioFromOpening(opening.match))));
  useEffect(()=>{if(!dirty)return;const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue="";};window.addEventListener("beforeunload",warn);return()=>window.removeEventListener("beforeunload",warn);},[dirty]);
  const revertSetup=()=>{if(!opening)return;setDraft(opening.recipe.scenario?structuredClone(opening.recipe.scenario):scenarioFromOpening(opening.match));setDraftSeed(opening.recipe.seed);setSetupError("");setSaveNotice("");};
  const applySetup=async()=>{
    if(!draft||busy||operating)return;
    if(view?.history.nodes.length&&!await confirmAction({title:"Replace test opening?",consequence:"Applying setup replaces this session’s command history and checkpoints. Saved scenarios are retained.",confirmLabel:"Apply setup"}))return;
    try{const config=validateScenarioConfig(draft),recipe=createTestRecipe(opening?.recipe.sessionId??crypto.randomUUID(),draftSeed,config);
      setBusy(true);setSetupError("");setSaveNotice("");setLaunch({recipe:{...recipe,publications:opening?.recipe.publications,catalogueDrafts:opening?.recipe.catalogueDrafts},attempt:(launch?.attempt??0)+1});
    }catch(cause){setSetupError(cause instanceof Error?cause.message:"Invalid scenario setup.");}
  };
  const applyDraftPreset=async(preset:TestDraftPreset)=>{
    if(!opening?.recipe.drafts||busy||operating)return;
    if(view?.history.nodes.length&&!await confirmAction({title:"Replace draft preset?",consequence:"Applying the preset starts a new command timeline.",confirmLabel:"Apply preset"}))return;
    try{
      await loadDraftValidation();
      const recipe=createTestRecipe(crypto.randomUUID(),opening.recipe.seed,undefined,{drafts:preset});
      setBusy(true);setSetupError("");setLaunch({recipe:{...recipe,publications:opening.recipe.publications,catalogueDrafts:opening.recipe.catalogueDrafts},attempt:(launch?.attempt??0)+1});
    }catch(cause){setSetupError(cause instanceof Error?cause.message:"Invalid draft preset.");}
  };
  const reloadCatalogue=async(publishedOnly=false)=>{
    if(!opening||busy||operating||opening.recipe.replay||dirty||publishedOnly&&opening.recipe.drafts)return;
    if(!await confirmAction({title:publishedOnly?"Test published versions?":"Refresh testing catalogue?",consequence:"Restart the opening and clear the current test timeline. Saved scenarios and local drafts are retained.",confirmLabel:"Restart test"}))return;
    const recipe={...opening.recipe,sessionId:crypto.randomUUID(),publications:undefined,catalogueDrafts:publishedOnly?[]:undefined};
    pauseAi();setPanel(null);setBusy(true);setLaunch({recipe,attempt:(launch?.attempt??0)+1});
  };
  const save=(now:number,copy=false)=>{
    if(!opening?.recipe.scenario||busy||operating||dirty||!view)return;
    try{
      const previous=copy?null:savedRef.current,id=previous?.id??crypto.randomUUID(),updatedAt=Math.max(now,(previous?.revision??0)+1);
      persistSavedScenario(accountId,{id,recipe:createTestRecipe(opening.recipe.sessionId,opening.recipe.seed,opening.recipe.scenario),updatedAt},previous?.revision);
      savedRef.current={id,revision:updatedAt};
      const recovered=persist(opening,view);
      setStorageWarning(recovered?"":"Scenario saved, but current session recovery is unavailable.");
      setSaveNotice("Scenario saved.");
    }catch(cause){setSaveNotice(cause instanceof Error?cause.message:"Scenario could not be saved.");}
  };
  const closeSetup=()=>{setMatrixEditing(false);setSetup(false);requestAnimationFrame(()=>document.querySelector<HTMLElement>('[data-testing-workspace] button[aria-label="Scenario setup"], [data-testing-workspace] button[aria-label="Draft presets"]')?.focus());};
  const locked=busy||operating||workerLost||Boolean(presentationFailure)||Boolean(view?.frame.fault)||setup||playing||blocking||(panel==="editor"&&Boolean(editorContext))||matrixEditing;
  const aiAvailable=Boolean(view&&!locked&&!presentation.paused&&!isCompletedSeriesResult(view.frame.match)&&view.history.nodes.length<TEST_HISTORY_LIMIT);
  const aiOwns=(actor:TestActor)=>!aiPaused&&actor!=="system"&&aiSeats.includes(actor);
  const changeController=(seat:TestSeat,enabled:boolean)=>{
    if(inFlight.current)return;
    const next=enabled?[...new Set([...aiSeats,seat])]:aiSeats.filter(item=>item!==seat);
    aiGeneration.current++;setAiSeats(next);setAiWaitRevision(undefined);setAiMessage("");
    setPlaying(false);setStoppedAt(undefined);
    if(!next.length)setAiPaused(true);
    else if(!aiSeats.length)setAiPaused(Boolean(!view||view.frame.fault||isCompletedSeriesResult(view.frame.match)||view.history.nodes.length>=TEST_HISTORY_LIMIT));
  };
  const resumeAi=()=>{
    if(!aiAvailable||!aiSeats.length)return;
    aiGeneration.current++;setAiWaitRevision(undefined);setAiMessage("");setStoppedAt(undefined);setAiPaused(false);
  };
  const stepAi=()=>{
    if(!aiAvailable||!aiSeats.length||inFlight.current)return;
    pauseAi();setAiWaitRevision(undefined);setStoppedAt(undefined);
    void operate({type:"ai",seats:aiSeats});
  };
  useEffect(()=>{
    if(aiPaused||!aiAvailable||!view||!aiSeats.length||aiWaitRevision===view.revision)return;
    const generation=aiGeneration.current;
    const timer=window.setTimeout(()=>{
      if(generation===aiGeneration.current&&!interventionPending.current)void operate({type:"ai",seats:aiSeats});
    },Math.round(600/rate));
    return()=>window.clearTimeout(timer);
  },[aiPaused,aiAvailable,view,aiSeats,aiWaitRevision,rate,operate]);
  const changeViewer=(id:"test-a"|"test-b")=>{if(blocking)return;setContext(null);setMatrixEditing(false);setViewer(id);setSelectedCard("");setBlocking(false);if(presentationFailed.current)recoverPresentation();};
  const togglePanel=(next:"timeline"|"diagnostics"|"editor"|"ai"|"session")=>{setContext(null);setMatrixEditing(false);setEditorContext(null);setSetup(false);setPanel(current=>current===next?null:next);};
  const closeDiagnostics=()=>{setPanel(null);requestAnimationFrame(()=>diagnosticsButton.current?.focus());};
  const toggleBreakpoint=(boundary:TraceBoundary)=>{
    const current=activeBreakpoints.current;
    const updated=current.includes(boundary)?current.filter(item=>item!==boundary):[...current,boundary];
    activeBreakpoints.current=updated;setBreakpoints(updated);
  };
  const applyIntervention=async(edit:Extract<TestIntent,{type:"intervene"}>["edit"])=>{
    const handle=runtime.current;
    if(!handle||busy||workerLost||setup||playing||interventionPending.current)return false;
    interventionPending.current=true;aiGeneration.current++;
    try{
      // Finish the active worker command (or invalidate an unsubmitted AI decision).
      while(inFlight.current&&runtime.current===handle&&!handle.isClosed())await new Promise<void>(resolve=>window.setTimeout(resolve,16));
      if(runtime.current!==handle||handle.isClosed())return false;
      return Boolean(await operate({type:"intervene",edit}));
    }finally{interventionPending.current=false;}
  };
  const submit=(actor:TestActor,command:GameCommand)=>{if(!locked&&!aiOwns(actor))void operate({type:"command",actor,command});};
  const seek=(node:number)=>{pauseAi();setPlaying(false);if(!busy&&!operating&&!workerLost)void operate({type:"seek",node});};
  const children=view?historyChildren(view.history):[],parent=view?.history.nodes[view.history.cursor-1]?.parent??0;
  const visiblePlayer=view?.frame.match.players[viewer==="test-a"?0:1]?.id??viewer;
  const isDraft=Boolean(opening?.recipe.drafts);
  // Match the live command contract: rejection must reject the promise, not
  // masquerade as success. The worker remains the sole authoritative writer.
  const boardRevision=view?.revision;
  const executeBoard=useCallback(async(actor:TestActor,command:GameCommand)=>{
    const reject=(message:string):never=>{setExecutionError(message);throw Error(message);};
    if(locked||presentationFailed.current||inFlight.current||(!aiPaused&&actor!=="system"&&aiSeats.includes(actor)))reject("The test is busy or this seat is controlled by AI.");
    if(boardRevision===undefined||currentView.current?.revision!==boardRevision)reject("The test frame has changed. Select the action again.");
    if(!await operate({type:"command",actor,command},false,true))reject("The test action was not accepted.");
  },[locked,aiPaused,aiSeats,boardRevision,operate]);
  const submitBoard=useCallback((command:GameCommand)=>executeBoard(viewer,command),[executeBoard,viewer]);
  const submitSystem=useCallback((command:GameCommand)=>executeBoard("system",command),[executeBoard]);
  const openEditor=(target?:TestEditorTarget)=>{if(target?.section==="Hide Matrix"){openMatrix();return;}setPlaying(false);setContext(null);setMatrixEditing(false);setEditorContext(target??null);setPanel("editor");};
  const openMatrix=()=>{const region=portalRoot?.querySelector<HTMLElement>("[data-hide-matrix-region]");setContext(null);if(!region)return;setPanel(null);setEditorContext(null);setMatrixRegion(region);setMatrixEditing(true);};
  const closeMatrix=()=>{setMatrixEditing(false);setMatrixRegion(null);};
  const matrixMatch=matrixEditing&&view&&setup&&draft?scenarioMatrixPreview(view.frame.match,draft):view?.frame.match;
  const applyMatrix=async(edit:Extract<TestIntent,{type:"intervene"}>["edit"])=>{
    if(!setup)return applyIntervention(edit);
    if(!draft||!matrixMatch)return false;
    setDraft(editScenarioMatrix(draft,matrixMatch,edit));setSetupError("");return true;
  };
  useEffect(()=>{if(!matrixEditing||!portalRoot)return;const region=portalRoot.querySelector<HTMLElement>("[data-hide-matrix-region]");if(region&&region!==matrixRegion)setMatrixRegion(region);},[matrixEditing,portalRoot,view,matrixRegion]);
  const cancelPress=()=>{if(press.current){window.clearTimeout(press.current.timer);press.current=null;}};
  const openContext=(element:Element|null,x:number,y:number)=>{if(!view||busy||workerLost||setup||playing||matrixEditing||Boolean(view.frame.fault)||panel==="editor"&&editorContext)return;const target=element;const region=portalRoot?.querySelector<HTMLElement>("[data-hide-matrix-region]");const rect=region?.getBoundingClientRect();const isObject=target?.closest("[data-zone-kind],[data-card-id],[data-target-player-id],[data-turn-progress-tracker]");const inMatrix=Boolean(target?.closest("[data-hide-matrix-region]")||(!isObject&&rect&&x>=rect.left&&x<=rect.right&&y>=rect.top&&y<=rect.bottom));setContext({x,y,target:resolveTestContext(view.frame.match,viewer==="test-a"?"A":"B",target,inMatrix)});};
  useEffect(()=>()=>{if(press.current)window.clearTimeout(press.current.timer);},[]);
  return <TestingCatalogueProvider value={catalogue}><section className={styles.workspace} data-setup-open={setup||undefined} data-diagnostics-open={panel==="diagnostics"||undefined} data-testing-workspace aria-label="Gameplay testing workspace">
    <header className={styles.header}>
      <Link ref={backRef} href={back} className={styles.iconButton} aria-label="Return to Testing" title="Return to Testing" onClick={async e=>{pauseAi();if(!dirty)return;e.preventDefault();if(await confirmAction({title:"Leave setup?",consequence:"Unapplied setup changes will be lost.",confirmLabel:"Leave"}))window.location.assign(back);}}><LucideIcon name="arrow-left"/></Link>
      <h1>{testRecipeTitle(opening?.recipe)}</h1>
      <button type="button" className={styles.iconButton} disabled={busy||operating||!opening||Boolean(opening.recipe.replay)} aria-label={isDraft?"Draft presets":"Scenario setup"} title={isDraft?"Draft presets":"Scenario setup"} aria-expanded={setup} onClick={()=>{setPlaying(false);setPanel(null);setContext(null);setMatrixEditing(false);if(setup)closeSetup();else setSetup(true);}}><LucideIcon name="sliders-horizontal"/></button>
      <button type="button" className={styles.iconButton} disabled={busy||operating||!opening?.recipe.scenario||dirty} aria-label="Save scenario" title="Save scenario" onClick={()=>save(Date.now())}><LucideIcon name="download"/></button>
      <button type="button" className={styles.iconButton} disabled={busy||operating||!opening||dirty} aria-label="Reset test opening" title="Reset test opening" onClick={retry}><LucideIcon name="refresh-cw"/></button>
      <button type="button" className={styles.iconButton} disabled={busy||operating||playing||blocking||!opening} aria-label="Switch player perspective" title={blocking?"Wait for the current animation to finish":viewer==="test-a"?"Viewing Player A — switch to B":"Viewing Player B — switch to A"} aria-pressed={viewer==="test-b"} onClick={()=>changeViewer(viewer==="test-a"?"test-b":"test-a")}><LucideIcon name="arrow-down-up"/></button>
      <button type="button" className={styles.iconButton} aria-label="Edit current state" title="Edit current state" aria-expanded={panel==="editor"} disabled={!view||busy||operating||workerLost||dirty||setup||playing||Boolean(view?.frame.fault)||view.history.nodes.length>=TEST_HISTORY_LIMIT} onClick={()=>togglePanel("editor")}><LucideIcon name="pencil"/></button>
      <button type="button" className={styles.iconButton} aria-label="AI controllers" title="AI controllers" aria-expanded={panel==="ai"} disabled={busy||dirty} onClick={()=>togglePanel("ai")}><LucideIcon name="bot"/></button>
      <button type="button" className={styles.iconButton} aria-label="Session management" title={catalogueWarnings.length?"Session management — testing catalogue needs attention":"Session management"} aria-describedby={catalogueWarnings.length?catalogueWarningDescriptionId:undefined} data-catalogue-warning={catalogueWarnings.length>0||undefined} aria-expanded={panel==="session"} disabled={dirty} onClick={()=>togglePanel("session")}><LucideIcon name="ellipsis"/></button>
      {catalogueWarnings.length>0&&<span id={catalogueWarningDescriptionId} hidden>Testing catalogue needs attention. Open to review the warnings.</span>}
    </header>
    <div className={styles.board} ref={setPortalRoot} aria-busy={busy||operating} style={presentation.width?{"--test-board-width":presentation.width+"px"} as CSSProperties:undefined} data-test-session={opening?.recipe.sessionId} data-test-fingerprint={view?.frame.fingerprint} data-test-perspective={viewer} data-test-node={view?.history.cursor} data-test-phase={view?.frame.match.phase} onContextMenu={event=>{if(event.defaultPrevented||!view||busy||workerLost||setup||playing||matrixEditing||Boolean(view.frame.fault))return;event.preventDefault();openContext(event.target instanceof Element?event.target:null,event.clientX,event.clientY);}}
      onPointerDown={event=>{if(event.pointerType!=="touch")return;const x=event.clientX,y=event.clientY,target=event.target instanceof Element?event.target:null;press.current={x,y,timer:window.setTimeout(()=>{press.current=null;openContext(target,x,y);},500)};}}
      onPointerMove={event=>{if(press.current&&Math.hypot(event.clientX-press.current.x,event.clientY-press.current.y)>10)cancelPress();}} onPointerUp={cancelPress} onPointerCancel={cancelPress}>
      {opening&&view&&portalRoot&&<TestBattlefieldBoundary key={`${opening.recipe.sessionId}:${epoch}:${viewer}`} onError={handlePresentationFailure} onRetry={recoverPresentation} onDiagnostics={()=>togglePanel("diagnostics")}><ReplayBattlefield match={view.frame.match} playerId={visiblePlayer} playbackRate={rate} observedAt={view.frame.clock} paused={presentation.paused} presentationEpoch={epoch} portalRoot={portalRoot} snapshotLabel="Test" containerLayout authoredCheckpoint={Boolean(opening.recipe.scenario||opening.recipe.drafts)} onBlockingChange={setBlocking} diagnostics={{observe:recording.observe,cancelRequest:cancelPresentation,layoutWidth:presentation.width,reduced:presentation.reduced}} testInput={{locked:locked||aiOwns(viewer),onCommand:submitBoard,onSystemCommand:submitSystem,onEditZone:(owner,zone)=>{if(!locked)openEditor({section:"Cards",seat:(owner==="player")===(viewer==="test-a")?"A":"B",zone});},onOpenTimeline:()=>togglePanel("timeline"),onSelectedCardChange:setSelectedCard,selectedCardId:selectedCard,events:view.frame.eventsBySeat?.[visiblePlayer]}}/></TestBattlefieldBoundary>}
      {busy&&!opening&&<div className={styles.state}><LoadingScreen variant="section" label="Preparing test session…"/></div>}
      {!busy&&error&&<div className={styles.state}><SystemState variant="section" tone="error" title="Test unavailable" description={error} actions={<>{launch&&<button type="button" className="bb-button" onClick={retry}>Retry</button>}<button type="button" className="bb-button bb-button--primary" onClick={()=>void restart()}>New test</button></>}/></div>}
    </div>
    <Suspense fallback={null}>
    {context&&view&&<TestContextMenu key={context.x+":"+context.y+":"+viewer} match={view.frame.match} x={context.x} y={context.y} target={context.target} onClose={()=>setContext(null)} onEdit={openEditor} onMatrix={openMatrix} onApply={applyIntervention}/>}
    </Suspense>
    <Suspense fallback={<LoadingScreen variant="section" label="Loading test tools…"/>}>
    {matrixEditing&&matrixRegion&&matrixMatch&&<TestMatrixEditor region={matrixRegion} match={matrixMatch} playerId={visiblePlayer} seat={viewer==="test-a"?"A":"B"} busy={busy||operating||workerLost} fixedInventory={setup} onApply={applyMatrix} onClose={closeMatrix}/>}
    {panel==="editor"&&!editorContext&&view&&<TestEditorLauncher seat={viewer==="test-a"?"A":"B"} onSelect={openEditor} onMatrix={openMatrix} onClose={()=>setPanel(null)}/>}
    {setup&&opening?.recipe.drafts&&<DraftPresetPanel key={opening.recipe.sessionId} value={opening.recipe.drafts} busy={busy} error={setupError} onApply={value=>void applyDraftPreset(value)} onClose={closeSetup}/>}
    {setup&&draft&&!matrixEditing&&<ScenarioEditor value={draft} seed={draftSeed} busy={busy} dirty={dirty} error={setupError} onChange={v=>{setDraft(v);setSetupError("");setSaveNotice("");}} onSeed={v=>{setDraftSeed(v);setSetupError("");setSaveNotice("");}} onApply={()=>void applySetup()} onRevert={revertSetup} onClose={closeSetup} onEditMatrix={openMatrix}/>}
    {!setup&&view&&panel==="editor"&&editorContext&&<TestStateEditor key={JSON.stringify(editorContext)} match={view.frame.match} cursor={view.history.cursor} busy={busy||operating||workerLost} error={executionError} initialTarget={editorContext} canUndo={view.history.cursor>0} onUndo={()=>seek(parent)} onClose={()=>{setPanel(null);setEditorContext(null);}} onApply={applyIntervention}/>}
    {panel==="ai"&&<TestAiControls onClose={()=>setPanel(null)} seats={aiSeats} paused={aiPaused} message={aiMessage} canRun={aiAvailable} canConfigure={Boolean(view&&!busy&&!operating&&!setup&&!dirty&&!workerLost&&!playing)} onChange={changeController} onPause={pauseAi} onResume={resumeAi} onStep={stepAi}/>}
    {panel==="session"&&<TestingWindow label="Session management" size="compact" modal={false} onClose={()=>setPanel(null)}><header><h2>Session management</h2><button aria-label="Close session management" onClick={()=>setPanel(null)}><LucideIcon name="x"/></button></header><div className={styles.sessionActions}>{catalogueWarnings.length>0&&<div className={styles.catalogueNotice} role="status"><h3>Testing catalogue</h3><ul>{catalogueWarnings.map((warning,index)=><li key={`${index}:${warning}`}>{warning}</li>)}</ul></div>}<button className="bb-button" type="button" disabled={busy||operating||!opening?.recipe.scenario||dirty} onClick={()=>save(Date.now(),true)}>Save a copy</button><button className="bb-button" type="button" disabled={busy||operating||!opening} onClick={()=>void restart()}>New test</button><button className="bb-button" type="button" disabled={busy||operating||!opening||Boolean(opening.recipe.replay)} onClick={()=>void reloadCatalogue()}>Refresh testing catalogue</button><button className="bb-button" type="button" disabled={busy||operating||!opening||Boolean(opening.recipe.replay||opening.recipe.drafts)} onClick={()=>void reloadCatalogue(true)}>Test published versions</button><button className="bb-button" type="button" disabled={locked||!view||["lobby","result"].includes(view.frame.match.phase)} onClick={async()=>{if(await confirmAction({title:"Resolve deadline?",consequence:"Advance the logical clock and apply the engine’s normal timeout behavior, including automatic decisions and timeout penalties.",confirmLabel:"Resolve deadline"}))submit("system",{type:"RESOLVE_DEADLINE"});}}>Resolve deadline</button><button className="bb-button" type="button" disabled={busy||operating} onClick={()=>void discard()}>Discard test</button></div></TestingWindow>}
    {!setup&&view&&panel==="timeline"&&<TestTimelinePanel history={view.history} busy={busy||operating||workerLost} onClose={()=>setPanel(null)} onOperate={intent=>{pauseAi();setPlaying(false);void operate(intent);}}/>}
    {!setup&&view&&panel==="diagnostics"&&<TestDiagnosticsPanel view={view} rejections={rejections.filter(attempt=>attempt.cursor===view.history.cursor)} breakpoints={breakpoints} stoppedAt={stoppedAt} error={presentationFailure||executionError} onToggleBreakpoint={toggleBreakpoint} onClose={closeDiagnostics} busy={busy||operating||workerLost} seed={opening?.recipe.seed??""} hasReplay={Boolean(opening?.recipe.replay)} analyze={analyze} simulate={simulate} assertions={assertions} onAssertions={saveAssertions} onExport={(source,checkpoint)=>void exportRegression(source,checkpoint)} recording={recording} presentation={presentation} onPresentation={setPresentation} onCancelPresentation={()=>setCancelPresentation(value=>value+1)}/>}
    </Suspense>
    <footer className={styles.footer}>
      <div className={styles.executionControls}>
        <button type="button" className={styles.iconButton} aria-label="Previous test step" title="Previous step" disabled={busy||operating||workerLost||setup||dirty||matrixEditing||Boolean(editorContext)||!view?.history.cursor} onClick={()=>seek(parent)}><LucideIcon name="chevron-left"/></button>
        <button type="button" className={styles.iconButton} aria-label={playing?"Pause playback":"Play timeline"} title={playing?"Pause":"Play timeline"} disabled={!playing&&(busy||operating||workerLost||Boolean(presentationFailure)||!children.length||setup||dirty||matrixEditing||Boolean(editorContext))} onClick={()=>{pauseAi();if(!playing)setStoppedAt(undefined);setPlaying(v=>!v);}}><LucideIcon name={playing?"pause":"play"}/></button>
        <button type="button" className={styles.iconButton} aria-label="Next test step" title="Next step" disabled={busy||operating||workerLost||setup||dirty||matrixEditing||Boolean(editorContext)||!children.length} onClick={()=>children.length===1?seek(children[0].id):togglePanel("timeline")}><LucideIcon name="chevron-right"/></button>
        <select data-select-numeric="" data-select-compact="" data-bb-control="field" aria-label="Playback speed" value={rate} onChange={e=>setRate(Number(e.target.value))}>{[.5,1,2,4].map(v=><option key={v} value={v}>{v}×</option>)}</select>
        <button type="button" className={styles.iconButton} aria-label="Test timeline" title="Timeline" aria-expanded={panel==="timeline"} disabled={!view||busy||operating||dirty} onClick={()=>togglePanel("timeline")}><LucideIcon name="history"/></button>
        <button ref={diagnosticsButton} type="button" className={styles.iconButton} aria-label="Rules diagnostics" title="Diagnostics" aria-expanded={panel==="diagnostics"} disabled={!view||busy||operating||dirty} onClick={()=>togglePanel("diagnostics")}><LucideIcon name="search"/></button>
      </div>
      <span className={styles.executionStatus}>{dirty?"Unapplied setup":busy?"Applying setup…":workerLost?"Worker disconnected":presentationFailure?"Presentation paused":view?.frame.fault?"Engine suspended":operating?"Executing…":stoppedAt?"Breakpoint · "+view?.history.cursor:view?"Step "+view.history.cursor+" / "+view.history.nodes.length+" · "+(viewer==="test-a"?"A":"B"):"Test"}</span>
      {workerLost&&<button type="button" className="bb-button" onClick={retry}>Restore session</button>}
      {opening&&<span className={styles.seed} title={opening.recipe.seed} aria-label={"Seed "+opening.recipe.seed}>Seed {opening.recipe.seed.slice(0,8)}</span>}
    </footer>
    {executionError&&panel!=="diagnostics"&&<p className={styles.warning} role="alert">{executionError}</p>}
    {saveNotice&&<p className={styles.warning} role="status">{saveNotice}</p>}
    {storageWarning&&<p className={styles.warning} role="status">{storageWarning}</p>}
  </section></TestingCatalogueProvider>;
}
