"use client";
import {useContextMenu} from "../application/useContextMenu";
import { AI_IDENTITY, aiIdentityText, isTrainingBot } from "../../lib/ai-identity";
import { AiOpponentAvatar } from "../profile/AiOpponentAvatar";
import {LoadingStatus} from "../application/LoadingIndicator";

import { LucideIcon } from "../design-system/LucideIcon";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties } from "react";
import type { MatchResultRecord } from "../../lib/persistence";
import type { ReplayBundle, ReplayTransportBundle } from "../../lib/engine/replay-types";
import { prepareTestingHandoff } from "../../lib/testing/testing-handoff";
import { assertReplayTestVersion, validateReplayTestReference } from "../../lib/testing/replay-checkpoint";
import { accountIsAdministrator } from "../../lib/admin-ai-visibility";
import { buildLocalReplayJournalDiagnostic } from "../../lib/replay-debug-diagnostic";
import { firstGameplayReplayFrameIndex, replayParticipants } from "../../lib/replay-view";
import { loadLocalReplayHistory, loadLocalReplayWhenReady } from "../../lib/replay-local-store";
import { reconstructLocalReplay, reconstructServerReplay } from "../../lib/replay-playback-client";
import { flushLocalReplayJournalAndWait } from "../../lib/replay-journal";
import { useAppFields } from "../application/AppProvider";
import { ReplayBattlefield } from "./ReplayBattlefield";
import styles from "./ReplayTheatre.module.css";

const SPEEDS = [0.5, 1, 2, 4] as const;
const POST_PRESENTATION_RESUME_HOLD_MS = 250;


function replayFrameHoldMs(bundle: ReplayBundle | null, index: number) {
  const frame = bundle?.frames[index];
  if (!frame) return 900;
  const previous = index > 0 ? bundle?.frames[index - 1] : undefined;
  let duration = 900;

  switch (frame.commandType) {
    case "CONFIRM_ROLL":
    case "ACTIVATE_REROLL":
      duration = 7000;
      break;
    case "ENERGIZE":
      duration = 1250;
      break;
    case "DRAW_TURN_CARD":
    case "DRAW_PENDING_CARD":
      duration = 950;
      break;
    case "REVEAL_DAMAGE_FLIP":
    case "PLAY_DAMAGE_FLIP":
      duration = 1250;
      break;
    case "PLAY_CARD":
    case "SUBMIT_CARD_CHOICE":
      duration = 1250;
      break;
    case "START_NEXT_SERIES_GAME":
      duration = 1500;
      break;
    default:
      break;
  }

  if (previous && previous.state.gameNumber !== frame.state.gameNumber) {
    duration = Math.max(duration, 1500);
  } else if (previous && previous.state.phase !== frame.state.phase) {
    duration = Math.max(duration, 1100);
  }
  if (frame.state.phase === "result") duration = Math.max(duration, 1800);
  return duration;
}

function downloadDebugText(text: string, replayId: string) {
  const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `replay-debug-${replayId.replace(/[^A-Za-z0-9._-]/g, "_")}.txt`;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function ReplayTheatre({ record, onBack }: { record: MatchResultRecord; onBack: () => void }) {
  const menu=useContextMenu();
  const { authUser } = useAppFields(["authUser"]);
  const administrator = accountIsAdministrator(authUser);
  const [bundle, setBundle] = useState<ReplayBundle | null>(null);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [presentationEpoch, setPresentationEpoch] = useState(0);
  const [portalRoot, setPortalRoot] = useState<HTMLElement | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [debugDownloading, setDebugDownloading] = useState(false);
  const [debugDownloadError, setDebugDownloadError] = useState("");
  const [testError, setTestError] = useState("");
  const [presentationBlocking,setPresentationBlocking]=useState(false);
  const lastBlocking=useRef(false);
  const [postPresentationResume, setPostPresentationResume] = useState(false);
  const [logOpen,setLogOpen]=useState(false);
  const logId=useId(),logTrigger=useRef<HTMLButtonElement>(null),logClose=useRef<HTMLButtonElement>(null),activeLogItem=useRef<HTMLButtonElement>(null),backButton=useRef<HTMLButtonElement>(null);
  const closeLog=useCallback(()=>{setLogOpen(false);requestAnimationFrame(()=>logTrigger.current?.focus());},[]);
  useEffect(()=>{backButton.current?.focus();},[]);
  useEffect(()=>{if(logOpen)logClose.current?.focus();},[logOpen]);
  useEffect(()=>{if(logOpen)activeLogItem.current?.scrollIntoView({block:"nearest"});},[logOpen,index]);
  useEffect(() => {
    let cancelled = false;
    const controller=new AbortController();
    setBundle(null);
    setIndex(0);
    setPlaying(false);
    lastBlocking.current=false;
    setPresentationBlocking(false);
    setPostPresentationResume(false);
    setPresentationEpoch(0);
    setError("");
    setStatus("loading");
    setLogOpen(false);
    setDebugDownloading(false);
    setDebugDownloadError("");
    const load = async () => {
      if (record.replayStorage === "local") {
        const archive = await loadLocalReplayWhenReady(record.replayId ?? record.id);
        if (!archive) throw new Error("This local replay is no longer available on this device.");
        const playerId = archive.recording.genesis.players[0]?.id;
        if (!playerId) throw new Error("This replay has no player perspective.");
        return reconstructLocalReplay(archive, playerId);
      }
      if (record.replayStorage === "server") {
        const response = await fetch(`/api/replays?id=${encodeURIComponent(record.replayId ?? record.id)}`, { cache: "no-store", signal:controller.signal });
        const data = await response.json() as { bundle?: ReplayTransportBundle; error?: string };
        if (!response.ok || !data.bundle) throw new Error(data.error ?? "Replay could not be loaded.");
        return reconstructServerReplay(data.bundle);
      }
      return null;
    };
    void load().then((next) => {
      if (cancelled) return;
      if (next) {
        if (!next.frames.length) throw new Error("This replay contains no displayable match states.");
        setBundle(next);
        setIndex(firstGameplayReplayFrameIndex(next.frames));
        setStatus("ready");
      } else {
        throw new Error("No playable replay data is attached to this record.");
      }
    }).catch((cause) => {
      if (cancelled) return;
      setError(cause instanceof Error ? cause.message : "Replay could not be loaded.");
      setStatus("error");
    });
    return () => { cancelled = true; controller.abort(); };
  }, [loadAttempt, record]);

  const frameCount = status==="ready" ? bundle?.frames.length??0 : 0;
  const frame = bundle?.frames[Math.min(index, Math.max(0, frameCount - 1))];
  const prepareReplayTest = () => {
    if (!administrator || !authUser || !bundle || !frame) return;
    setPlaying(false);
    setTestError("");
    try {
      assertReplayTestVersion(bundle.archive.versions);
      const next = bundle.frames[index + 1];
      if (!next || frame.label.startsWith("Replay gap") || next.label.startsWith("Replay gap")) {
        throw Error("Select the frame immediately before an available recorded command.");
      }
      const replay = validateReplayTestReference({
        id: bundle.archive.replayId, storage: record.replayStorage,
        before: frame.state.version, after: next.state.version, command: next.commandType,
      });
      window.location.assign(prepareTestingHandoff(sessionStorage,authUser.id,{ replay },crypto.randomUUID(),Date.now()));
    } catch (cause) {
      setTestError(cause instanceof Error ? cause.message : "Replay checkpoint unavailable.");
    }
  };
  // Seeking settles presentation immediately. Only sequential autoplay animates.
  const seek = useCallback((next: number) => {
    if(!frameCount)return;
    setTestError("");
    const clamped=Math.max(0,Math.min(frameCount-1,next));
    if(clamped===index&&!presentationBlocking)return;
    setPostPresentationResume(false);
    lastBlocking.current=false;
    setPresentationBlocking(false);
    setPresentationEpoch(value=>value+1);
    setIndex(clamped);
  },[frameCount,index,presentationBlocking]);

  // Rolling and coin tosses block frame advancement, not the shared presentation clock.
  // The user's play/pause intention remains independent of that barrier.
  const handlePresentationBlocking=useCallback((blocking:boolean)=>{if(lastBlocking.current&&!blocking)setPostPresentationResume(true);lastBlocking.current=blocking;setPresentationBlocking(blocking);},[]);

  const downloadReplayDebugData = useCallback(async () => {
    if (!administrator || debugDownloading) return;
    const replayId = record.replayId ?? record.id;
    setDebugDownloading(true);
    setDebugDownloadError("");
    try {
      if (record.replayStorage === "local") {
        let journalFlushError: string | null = null;
        try {
          await flushLocalReplayJournalAndWait();
        } catch (cause) {
          journalFlushError = cause instanceof Error ? cause.message : String(cause);
        }
        const [archive, localJournal] = await Promise.all([
          loadLocalReplayWhenReady(replayId),
          loadLocalReplayHistory(replayId),
        ]);
        if (!archive) throw new Error("This local replay is no longer available on this device.");
        downloadDebugText(`${JSON.stringify({
          schemaVersion: 2,
          generatedAt: new Date().toISOString(),
          source: "local",
          notice: "Administrator replay diagnostic generated from this device's local replay archive and raw engine-history journal.",
          journalFlushError,
          localJournalSummary: buildLocalReplayJournalDiagnostic(localJournal),
          record,
          archive,
          localJournal,
        }, null, 2)}\n`, replayId);
        return;
      }
      if (record.replayStorage !== "server") {
        throw new Error("No replay archive is available for this record.");
      }
      const response = await fetch(`/api/replays/debug?id=${encodeURIComponent(replayId)}`, {
        cache: "no-store",
      });
      if (!response.ok) {
        let message = "Replay debug data could not be downloaded.";
        try {
          const result = await response.json() as { error?: string };
          if (result.error) message = result.error;
        } catch {}
        throw new Error(message);
      }
      downloadDebugText(await response.text(), replayId);
    } catch (cause) {
      setDebugDownloadError(cause instanceof Error ? cause.message : "Replay debug data could not be downloaded.");
    } finally {
      setDebugDownloading(false);
    }
  }, [administrator, debugDownloading, record]);

  useEffect(() => {
    if (!playing || presentationBlocking || frameCount < 2) return;
    if (index >= frameCount - 1) {
      // Allow the final frame's ordinary movements to settle before stopping.
      const timer=window.setTimeout(()=>setPlaying(false),Math.max(900,replayFrameHoldMs(bundle,index))/speed);
      return ()=>window.clearTimeout(timer);
    }
    const holdMs = postPresentationResume ? POST_PRESENTATION_RESUME_HOLD_MS : replayFrameHoldMs(bundle, index);
    const timer = window.setTimeout(() => {
      setPostPresentationResume(false);
      setIndex((current) => {
        if (current >= frameCount - 1) {
          setPlaying(false);
          return current;
        }
        return current + 1;
      });
    }, holdMs / speed);
    return () => window.clearTimeout(timer);
  }, [bundle, frameCount, index, playing, postPresentationResume, presentationBlocking, speed]);

  const togglePlayback=useCallback(()=>{
    if(frameCount<2)return;
    if(!playing&&index>=frameCount-1&&!presentationBlocking)seek(0);
    setPlaying(value=>!value);
  },[presentationBlocking,frameCount,playing,index,seek]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if(event.defaultPrevented)return;
      if(event.key==="Escape"){
        event.preventDefault();
        if(logOpen)closeLog();else onBack();
        return;
      }
      const target=event.target;
      if(target instanceof HTMLElement&&target.closest("input,select,textarea,button,a,[contenteditable=true]"))return;
      if(event.key===" "){event.preventDefault();togglePlayback();}
      else if(event.key==="ArrowLeft"){event.preventDefault();seek(index-1);}
      else if(event.key==="ArrowRight"){event.preventDefault();seek(index+1);}
      else if(event.key==="Home"){event.preventDefault();seek(0);}
      else if(event.key==="End"){event.preventDefault();seek(frameCount-1);}
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [frameCount,index,onBack,presentationBlocking,seek,togglePlayback,logOpen,closeLog]);

  const participants=useMemo(()=>replayParticipants(bundle?.frames??[],bundle?.perspectivePlayerId),[bundle]);
  const training=record.mode==="training"||Boolean(bundle?.frames.at(-1)?.state.players.some(p=>isTrainingBot(p.id)));
  const markers=useMemo(()=>{
    // Group coincident major events; the full action log contains every frame.
    const distinct=new Map<number,string>();
    for(const marker of bundle?.markers??[]){
      if(marker.type!=="game"&&marker.type!=="result"&&marker.type!=="start")continue;
      if(marker.index<0||marker.index>=frameCount)continue;
      const label=aiIdentityText(marker.label,training);
      distinct.set(marker.index,distinct.has(marker.index)?distinct.get(marker.index)+" · "+label:label);
    }
    return [...distinct].map(([index,label])=>({index,label}));
  },[bundle,frameCount,training]);
  const debugDownloadAvailable = administrator
    && (record.replayStorage === "server" || record.replayStorage === "local");

  const logEntries=useMemo(()=>!logOpen?[]:(bundle?.frames??[]).map(entry=>({index:entry.index,label:aiIdentityText(entry.label,training)})),[logOpen,bundle,training]);
  const first=participants.first,second=bundle?participants.second:{name:training?AI_IDENTITY.name:record.opponent||"Unknown Brawler",score:"—",winner:false,isAI:training};
  const canSeek=frameCount>0;
  const position=Math.min(index,Math.max(0,frameCount-1));
  return (
    <section className={styles.theatre} data-replay-viewer aria-label="Replay viewer">
      <div className={styles.board} ref={setPortalRoot} aria-busy={status==="loading"}>
        {frame ? (
          <ReplayBattlefield
            match={frame.state}
            observedAt={frame.at}
            playerId={bundle?.perspectivePlayerId}
            playbackRate={speed}
            paused={!playing}
            presentationEpoch={presentationEpoch}
            portalRoot={portalRoot}
            onBlockingChange={handlePresentationBlocking}
          />
        ) : (
          <div className={styles.stageStatus} data-status={status} role={status==="error"?"alert":"status"}>
            <LucideIcon name={status==="loading"?"history":"circle-alert"} size={32}/>
            <strong>{status==="loading"?"Reconstructing battlefield":"Replay could not be displayed"}</strong>
            {status==="loading"?<p>Preparing the saved match states…</p>:<><p>{error||"No displayable replay data is available."}</p><button className="bb-button" type="button" onClick={()=>setLoadAttempt(value=>value+1)}>Retry replay</button></>}
            {status==="error"&&<button type="button" className="bb-button" onClick={onBack}>Return to Records</button>}
          </div>
        )}
      </div>
      <header className={styles.header}>
        <button ref={backButton} className={styles.iconButton} type="button" onClick={onBack} aria-label="Return to Match Records" title="Return to Match Records"><LucideIcon name="arrow-left" size={20}/></button>
        <span className={styles.firstName} title={first.name}>{first.isAI&&<AiOpponentAvatar/>}{first.name}</span>
        <span className={styles.score} aria-label={bundle?first.name+" "+first.score+", "+second.name+" "+second.score:"Recorded score "+(record.score||"unavailable")}>
          {bundle?<><strong data-winner={first.winner}>{first.score}</strong><span>–</span><strong data-winner={second.winner}>{second.score}</strong></>:<strong>{record.score||"—"}</strong>}
        </span>
        <span className={styles.secondName} title={second.name}>{second.isAI&&<AiOpponentAvatar/>}{second.name}</span>
        <button ref={logTrigger} className={styles.iconButton} type="button" aria-label="Event log" title="Event log" aria-expanded={logOpen} aria-controls={logOpen?logId:undefined} onClick={()=>logOpen?closeLog():setLogOpen(true)}><LucideIcon name="list" size={20}/></button>
      </header>

      {logOpen&&<aside className={styles.logDrawer} id={logId} aria-label="Event log">
        <header className={styles.logHeader}><h2>Event Log</h2><button ref={logClose} className={styles.iconButton} type="button" onClick={closeLog} aria-label="Close event log"><LucideIcon name="x" size={20}/></button></header>
        <div className={styles.logBody}>
          {frame&&<p className={styles.logContext}>Game {frame.state.gameNumber} · Turn {frame.state.turn} · {frame.state.stepLabel}</p>}
          {status==="loading"?<LoadingStatus className={styles.logContext} label="Loading recorded actions…"/>:status==="error"?<p className={styles.logContext}>{error}</p>:null}
          {logEntries.length>0&&<ol className={styles.events}>
            {logEntries.map(entry=><li key={entry.index}><button ref={entry.index===position?activeLogItem:undefined} type="button" aria-current={entry.index===position?"step":undefined} disabled={!canSeek} {...menu.bind(entry.label,[{label:"Jump to this event",run:()=>seek(entry.index),disabled:!canSeek},{label:"Copy event text",run:()=>{void navigator.clipboard.writeText(entry.label).catch(()=>{});}}])} onClick={()=>seek(entry.index)}>
              <span>{entry.index+1}</span><span>{entry.label}</span>
            </button></li>)}
          </ol>}
          {administrator&&status==="ready"&&<div className={styles.diagnostics}>
            <button type="button" className="bb-button" onClick={prepareReplayTest}>Test from this position</button>
            {testError&&<p role="alert">{testError}</p>}
          </div>}
          {debugDownloadAvailable&&<div className={styles.diagnostics}>
            <button type="button" className="bb-button" onClick={()=>void downloadReplayDebugData()} disabled={debugDownloading}>{debugDownloading?"Preparing Replay Debug Data…":"Download Replay Debug Data"}</button>
            {debugDownloadError&&<p role="alert">{debugDownloadError}</p>}
          </div>}
        </div>
      </aside>}

      <footer className={styles.controls}>
        <div className={styles.timeline} style={{"--replay-position":(frameCount>1?position/(frameCount-1)*100:0)+"%"} as CSSProperties}>
          <input aria-label="Replay position" type="range" min={0} max={Math.max(0,frameCount-1)} value={position} disabled={!canSeek||frameCount<2} onChange={event=>seek(Number(event.target.value))}/>
          <div className={styles.markers} aria-label="Major replay events">
            {markers.map(marker=><button type="button" key={marker.index} style={{left:(frameCount>1?marker.index/(frameCount-1)*100:0)+"%"}} disabled={!canSeek} {...menu.bind(marker.label,[{label:"Jump to event",run:()=>seek(marker.index),disabled:!canSeek},{label:"Copy event label",run:()=>{void navigator.clipboard.writeText(marker.label).catch(()=>{});}}])} onClick={()=>seek(marker.index)} title={marker.label} aria-label={"Jump to "+marker.label}/>)}
          </div>
        </div>
        <div className={styles.controlRow}>
          {menu.popup}
          <div className={styles.transport} tabIndex={0} {...menu.bind("Replay playback",[{label:playing?"Pause":"Play",run:togglePlayback,disabled:!canSeek||frameCount<2},{label:"First frame",run:()=>seek(0),disabled:!canSeek||!position},{label:"Previous frame",run:()=>seek(position-1),disabled:!canSeek||!position},{label:"Next frame",run:()=>seek(position+1),disabled:!canSeek||position>=frameCount-1},{label:"Last frame",run:()=>seek(frameCount-1),disabled:!canSeek||position>=frameCount-1}])}>
            <button className={styles.iconButton} type="button" onClick={()=>seek(0)} disabled={!canSeek||!position} aria-label="First replay frame" title="First replay frame"><LucideIcon name="skip-back" size={18}/></button>
            <button className={styles.iconButton} type="button" onClick={()=>seek(position-1)} disabled={!canSeek||!position} aria-label="Previous replay frame" title="Previous replay frame"><LucideIcon name="step-back" size={20}/></button>
            <button className={styles.iconButton} type="button" onClick={togglePlayback} disabled={!canSeek||frameCount<2} aria-label={playing?"Pause replay":"Play replay"} title={playing?"Pause replay":"Play replay"}><LucideIcon name={playing?"pause":"play"} size={22}/></button>
            <button className={styles.iconButton} type="button" onClick={()=>seek(position+1)} disabled={!canSeek||position>=frameCount-1} aria-label="Next replay frame" title="Next replay frame"><LucideIcon name="step-forward" size={20}/></button>
            <button className={styles.iconButton} type="button" onClick={()=>seek(frameCount-1)} disabled={!canSeek||position>=frameCount-1} aria-label="Last replay frame" title="Last replay frame"><LucideIcon name="skip-forward" size={18}/></button>
          </div>
          <span className={styles.frameCount} aria-label="Current replay frame">{frameCount?position+1:0}/{frameCount}</span>
          <select data-select-numeric="" data-select-compact="" className={styles.speed} aria-label="Playback speed" value={speed} onChange={event=>setSpeed(Number(event.target.value) as typeof speed)} disabled={!canSeek||frameCount<2}>
            {SPEEDS.map(value=><option value={value} key={value}>{value}×</option>)}
          </select>
        </div>
      </footer>
    </section>
  );
}
