"use client";

import { OriginalImage } from "@/components/media/OriginalImage";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useState,
  type CSSProperties,
} from "react";
import { createPortal } from "react-dom";
import type { MatchState } from "../../lib/game";
import type {GameCommand} from "../../lib/engine/types";
import {rollStartPoint, BATTLE_PLANET_PHYSICAL_SIMULATION_PROFILE} from "../../lib/rules/physical-simulation";
import {CORE_BACK_ART} from "./corePlacementMovements";
import { GRID_WIDTH, GRID_HEIGHT, MATRIX_CORE_SIZE, MATRIX_VIEW_BOX, cellPosition, cellPolygon } from "./hideMatrixGeometry";
import {CorePlacementRail} from "./CorePlacementRail";
import {CorePlacementCamera} from "./CorePlacementCamera";
import {CorePlacementMotion} from "./CorePlacementMotion";
import type {CorePlacementController} from "./useCorePlacement";
import {
  allRollTargetsSelected,
  availableRollTargets,
  playerCanConfirmRoll,
  playerCanSelectRollTarget,
  rollTargetCanConfirm,
  rollResultSignature,
} from "../../lib/rolling";
import { dispatchLocalGameAction } from "../../lib/engine/local-command-dispatcher";
import { useBakuCorePresentation,useRollVisualElapsed } from "./BakuCorePresentation";
import {measureCoreTransfer,type CoreTransferGeometry} from "./animation/geometry/coreAnchors";
import {easeInOut,unitProgress} from "./animation/primitives/elementMotion";
import { coreTransferDestination, CORE_TRANSFER_DURATION_MS, ROLL_TRACE_MS } from "./bakuCorePresentationState";
import { rollPresentationViews } from "./rollPresentationView";
import { writeCoordinatedMatch } from "./MatchStateCoordinator";
import { RollResultLayer } from "./RollResultLayer";
import styles from "./BakuCoreLayer.module.css";
import {TargetingLayer} from "./TargetingLayer";
import type {ChoiceField} from "../../lib/rules/choices";
import {useBoardChoiceHud} from "./boardChoiceHud";
import actionStyles from "./MatchHudLayer.module.css";
import { matchCommandHeaders, readMatchStore } from "./matchStore";
import {
  orientMatrixPath,
  orientMatrixPoint,
  playerUsesOppositeMatrixPerspective,
} from "./matrixPerspectiveState";


type PortalTargets = {
  playArea: HTMLElement | null;
  matrixRegion: HTMLElement | null;
  actionSlot: HTMLElement | null;
};

const EMPTY_TARGETS: PortalTargets = {
  playArea: null,
  matrixRegion: null,
  actionSlot: null,
};

function rollTracePath(points: readonly { x: number; y: number }[]) {
  if (points.length < 2) return "";
  if (points.length === 2) return `M ${points[0].x} ${points[0].y} L ${points[1].x} ${points[1].y}`;
  const [start, control, end, secondary] = points;
  return `M ${start.x} ${start.y} Q ${control.x} ${control.y} ${end.x} ${end.y}`
    + (secondary ? ` L ${secondary.x} ${secondary.y}` : "");
}

function RollTraceLayer({match,localPlayerId,signature,oppositePerspective,phase,reducedMotion}:{
  match:MatchState;localPlayerId:string;signature:string;oppositePerspective:boolean;
  phase:"target"|"trace"|"results";reducedMotion:boolean;
}){
  const elapsedInPhase=useRollVisualElapsed();
  const id=useId();
  const views=rollPresentationViews(match,localPlayerId);
  const traceStyle={"--roll-trace-progress":phase==="trace"?easeInOut(unitProgress(elapsedInPhase,ROLL_TRACE_MS)):1,"--roll-impact-progress":reducedMotion?1:unitProgress(elapsedInPhase,220)} as CSSProperties;
  return <svg className={styles.rollTraceLayer} viewBox={MATRIX_VIEW_BOX} preserveAspectRatio="xMidYMid meet" role="img"
    aria-label="Bakugan roll trajectories" data-phase={phase} data-reduced-motion={reducedMotion} style={traceStyle}>
    {views.map((view,index)=>{
      const roll=view.outcome;
      const target=cellPosition(roll.target,oppositePerspective);
      const path=orientMatrixPath(roll.path??[],oppositePerspective,GRID_WIDTH,GRID_HEIGHT);
      const endpoint=path.at(-1);
      const gradientId=id+"-roll-"+index;
      const multi=view.colors.length>1;
      const stroke=multi?`url(#${gradientId})`:view.colors[0];
      const endColor=view.colors.at(-1);
      return <g key={signature+":"+roll.playerId} data-owner={view.owner}
        style={{"--trace-color":view.colors[0],"--trace-end-color":endColor,"--trace-stroke":stroke} as CSSProperties}>
        {multi&&path.length>=2&&<defs><linearGradient id={gradientId} gradientUnits="userSpaceOnUse"
          x1={path[0].x} y1={path[0].y} x2={endpoint!.x} y2={endpoint!.y}>
          {view.colors.map((color,i)=><stop key={i} offset={i/(view.colors.length-1)} stopColor={color}/>)}
        </linearGradient></defs>}
        {target&&<circle className={styles.rollTraceTarget} cx={target.x} cy={target.y} r={MATRIX_CORE_SIZE*.62}/>}
        {phase!=="target"&&path.length>=2&&<g key={phase==="trace"?"drawing":"complete"}>
          <path className={styles.rollTraceOutline} d={rollTracePath(path)} pathLength={1}/>
          <path className={styles.rollTracePath} d={rollTracePath(path)} pathLength={1}/>
        </g>}
        {phase==="results"&&endpoint&&<circle className={styles.rollTraceEndpoint} cx={endpoint.x} cy={endpoint.y} r={9}/>}
        {phase==="results"&&view.cores.map(p=>{
          const point=cellPosition(p.cell,oppositePerspective);
          return point?<circle key={p.cell} className={styles.rollTraceImpact} cx={point.x} cy={point.y} r={MATRIX_CORE_SIZE*.63}/>:null;
        })}
      </g>;
    })}
  </svg>;
}

function samePortalTargets(previous: PortalTargets, next: PortalTargets) {
  return previous.playArea === next.playArea && previous.matrixRegion === next.matrixRegion && previous.actionSlot === next.actionSlot;
}

function CoreTransferSprite({match,playerId,playArea,cell,oppositePerspective,active}:{match:MatchState;playerId?:string;playArea:HTMLElement;cell:string;oppositePerspective:boolean;active:boolean}){
  const elapsedInPhase=useRollVisualElapsed();
  const [geometry,setGeometry]=useState<CoreTransferGeometry|null>(null);
  const placement=match.placements.find(candidate=>candidate.cell===cell);
  const destination=coreTransferDestination(match,playerId,cell),owner=destination?.owner,slot=destination?.slot,bakuganId=destination?.bakuganId;
  useLayoutEffect(()=>{setGeometry(owner&&slot&&bakuganId?measureCoreTransfer(playArea,match,cell,oppositePerspective,owner,slot,bakuganId):null);},[playArea,match,cell,oppositePerspective,owner,slot,bakuganId,active]);
  if(!placement||!geometry||!active)return null;
  const progress=easeInOut(unitProgress(elapsedInPhase,CORE_TRANSFER_DURATION_MS));
  const x=geometry.sourceX+(geometry.destinationX-geometry.sourceX)*progress,y=geometry.sourceY+(geometry.destinationY-geometry.sourceY)*progress;
  return <OriginalImage className={styles.transferCore} src={placement.core.art} alt="" aria-hidden="true" draggable={false}
    data-core-cell={cell} style={{width:geometry.sourceSize+(geometry.destinationSize-geometry.sourceSize)*progress,transform:`translate(calc(${x}px - 50%),calc(${y}px - 50%)) rotate(${geometry.destinationRotation*progress}deg)`}}/>;
}

export function BakuCoreLayer({
  match,
  playerId,
  readOnly = false,
  allowReadOnlyRollPresentation = false,
  testSubmit,
  placement,
  portalRoot,
}: {
  match: MatchState | null;
  playerId?: string;
  readOnly?: boolean;
  allowReadOnlyRollPresentation?: boolean;
  testSubmit?:(command:GameCommand)=>Promise<void>;
  placement?:CorePlacementController;
  portalRoot?:HTMLElement|null;
}) {
  const [targets, setTargets] = useState<PortalTargets>(EMPTY_TARGETS);
  const [selectedCoreCell, setSelectedCoreCell] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const {phase,presentationMatch,reducedMotion,rollPresentationPending,deferredCoreCells,transferringCoreCells,dismissRollResults}=useBakuCorePresentation();
  const resultSignature=rollResultSignature(match);
  const showPresentation=(!readOnly||allowReadOnlyRollPresentation)&&Boolean(resultSignature);
  const showTrace=showPresentation&&(phase==="target"||phase==="trace"||phase==="results");
  const rollSnapshot=presentationMatch??match;

  useEffect(() => {
    let frame = 0;
    const measure = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        const root=readOnly?portalRoot:document;
        const playArea=root?.querySelector<HTMLElement>('[data-presentation-mode="'+(readOnly?"replay":"live")+'"] [data-gameplay-surface="true"]')??null;
        const next = {
          playArea,
          matrixRegion:playArea?.querySelector<HTMLElement>('[data-hide-matrix-region="true"]')??null,
          actionSlot:readOnly?(testSubmit?portalRoot?.querySelector<HTMLElement>('[aria-label="Available player actions"] [data-slot="primary"]')??null:null):document.querySelector<HTMLElement>('[aria-label="Available player actions"] [data-slot="primary"]'),
        };
        setTargets((previous) => samePortalTargets(previous, next) ? previous : next);
      });
    };

    measure();
    const secondFrame = window.requestAnimationFrame(measure);
    window.addEventListener("resize", measure);
    return () => {
      window.cancelAnimationFrame(frame);
      window.cancelAnimationFrame(secondFrame);
      window.removeEventListener("resize", measure);
    };
  }, [match?.id, match?.version, playerId,readOnly,testSubmit,portalRoot]);

  useEffect(() => {
    const resolvedActorId = playerId ?? match?.players[0]?.id;
    if (!["target", "reroll"].includes(match?.phase ?? "") || (resolvedActorId && match?.targets[resolvedActorId])) {
      setSelectedCoreCell("");
    }
  }, [match?.phase, match?.players, match?.version, match?.targets, playerId]);

  useEffect(() => {
    const onBlankPlaymat = (event: PointerEvent) => {
      if (!(event.target instanceof Element)) return;
      if (!event.target.closest('[data-gameplay-surface="true"]')) return;
      if (event.target.closest("[data-core-cell], button, [role=button], input, select, textarea, a")) return;
      setSelectedCoreCell("");
    };
    document.addEventListener("pointerdown", onBlankPlaymat);
    return () => document.removeEventListener("pointerdown", onBlankPlaymat);
  }, []);

  const localPlayer = match?.players.find((candidate) => candidate.id === playerId)
    ?? match?.players[0];
  const actorId = playerId ?? localPlayer?.id;
  const oppositePerspective = playerUsesOppositeMatrixPerspective(match, actorId);
  const activeChoice=useBoardChoiceHud();
  const placementActive=Boolean(placement?.view&&!rollPresentationPending);
  const legalPlacement=placementActive&&placement?.canPlace&&placement.selectedId?placement.view?.legalCells??[]:[];
  const selectable = (!readOnly||Boolean(testSubmit)) && !rollPresentationPending && !activeChoice && !match?.pendingChoice && playerCanSelectRollTarget(match, actorId);
  const availableCells = useMemo(
    () => new Set(availableRollTargets(match).map((placement) => placement.cell)),
    [match],
  );
  const selectReady = rollTargetCanConfirm(match, actorId, selectedCoreCell);
  const rollReady = playerCanConfirmRoll(match, actorId);
  const primaryAction = (readOnly&&!testSubmit)||placementActive||rollPresentationPending||activeChoice||match?.pendingChoice ? null : selectReady ? "select" : rollReady ? "roll" : null;
  const deferredSet = new Set(deferredCoreCells);
  const transferringSet = new Set(transferringCoreCells);
  const preparedTransferCells = [...new Set([...deferredCoreCells, ...transferringCoreCells])];
  const visiblePlacements = match?.placements.filter((placement) => (
    !placement.attachedTo || deferredSet.has(placement.cell)
  )) ?? [];
  const landedColors=new Map<string,string>();
  if(rollSnapshot&&showPresentation&&phase==="results"){
    for(const view of rollPresentationViews(rollSnapshot,playerId)){
      for(const placement of view.cores)if(deferredSet.has(placement.cell))landedColors.set(placement.cell,view.colors.at(-1)??"var(--bb-muted)");
    }
  }

  const submit = async (
    action: "target" | "roll",
    payload: Record<string, unknown>,
  ) => {
    if ((readOnly&&!testSubmit) || !match || !actorId || busy) return;
    setBusy(true);
    setError("");
    try {
      if(testSubmit)await testSubmit(action==="target"?{type:"SELECT_ROLL_TARGET",cell:String(payload.cell)}:{type:"CONFIRM_ROLL"});
      else {
      const stored = readMatchStore();
      if (!stored.online) {
        let next = dispatchLocalGameAction(match, actorId, action, payload);
        const bot = next.players.find((player) => player.id === "training-bot");
        if (action === "target" && bot && playerCanSelectRollTarget(next, bot.id)) {
          const selectedCell = String(payload.cell ?? "");
          const choices = availableRollTargets(next);
          const botCell = choices.find((placement) => placement.cell !== selectedCell)?.cell
            ?? choices[0]?.cell;
          if (botCell) next = dispatchLocalGameAction(next, bot.id, "target", { cell: botCell });
        }
        if (action === "roll" && bot && playerCanConfirmRoll(next, bot.id)) {
          next = dispatchLocalGameAction(next, bot.id, "roll");
        }
        writeCoordinatedMatch(next);
      } else {
        const response = await fetch("/api/game", {
          method: "POST",
          cache: "no-store",
          headers: matchCommandHeaders(stored),
          body: JSON.stringify({
            action,
            code: match.code,
            playerId: actorId,
            expectedVersion: match.version,
            payload,
          }),
        });
        const data = await response.json() as { state?: MatchState; error?: string };
        if (data.state) writeCoordinatedMatch(data.state);
        if (!response.ok) throw new Error(data.error ?? "The BakuCore action could not be completed.");
      }
      }
      setSelectedCoreCell("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The BakuCore action could not be completed.");
    } finally {
      setBusy(false);
    }
  };

  const confirmCoreSelection = () => {
    if (!selectedCoreCell) return;
    void submit("target", { cell: selectedCoreCell });
  };

  const confirmPlayerRoll = () => {
    void submit("roll", {});
  };

  const toggleCore = (cell: string) => {
    if (!selectable || !availableCells.has(cell)) return;
    setSelectedCoreCell((current) => current === cell ? "" : cell);
  };

  const rollField=useMemo<ChoiceField|null>(()=>selectable&&match&&actorId?{id:"coreCell",kind:"core",label:"Select a roll target",chooserId:actorId,visibility:"secret-until-reveal",timing:"announce",minimum:1,maximum:1,required:true,options:availableRollTargets(match).map(placement=>({id:placement.cell,label:placement.revealed?placement.core.name:"Face-down "+placement.core.type+" BakuCore"}))}:null,[selectable,match,actorId]);
  const [hoverCore,setHoverCore]=useState("");
  const rollSelection=useMemo(()=>selectedCoreCell?[selectedCoreCell]:[],[selectedCoreCell]);

  const actorIndex=match?.players.findIndex(p=>p.id===actorId)??-1;
  const origin=actorIndex>=0?orientMatrixPoint(rollStartPoint(actorIndex,BATTLE_PLANET_PHYSICAL_SIMULATION_PROFILE),oppositePerspective,GRID_WIDTH,GRID_HEIGHT):null;
  const previewCells=rollField?[...new Set([selectedCoreCell,hoverCore])].filter(cell=>availableCells.has(cell)):[];
  return (
    <>
      <CorePlacementCamera region={targets.matrixRegion} match={match} playerId={actorId} active={placementActive} locked={Boolean(placement?.pointerActive)}/>
      <CorePlacementMotion match={match} playerId={actorId} region={targets.matrixRegion} playArea={targets.playArea} mode={readOnly?"replay":"live"} portalRoot={portalRoot} origin={placement?.origin} blocked={rollPresentationPending}/>
      {placementActive&&placement&&match&&targets.playArea&&targets.matrixRegion&&createPortal(
        <CorePlacementRail controller={placement} version={match.version} region={targets.matrixRegion}/>,targets.playArea)}
      {rollField&&match&&actorId&&<TargetingLayer session={{id:match.id+":roll:"+match.turn+":"+actorId,field:rollField,selected:rollSelection,sourceId:match.pendingReroll?.bakuganId??match.selected[actorId]??"",sourceKind:"bakugan",nativeRoll:true,busy,toggle:toggleCore}}/>}
      {targets.matrixRegion && createPortal(
        <>
          <svg
            className={styles.matrixLayer}
            viewBox={MATRIX_VIEW_BOX}
            preserveAspectRatio="xMidYMid meet"
            aria-label="BakuCores in the Hide Matrix"
            data-placement-matrix
            data-perspective={oppositePerspective ? "opposite" : "local"}
          >
            {legalPlacement.map(cell=><g key={"placement:"+cell} role="button" tabIndex={0} aria-label={"Place BakuCore at "+cell}
              data-placement-cell={cell} data-placement-hovered={placement?.hoverCell===cell}
              className={styles.placementCell}
              onClick={()=>{if(placement)void placement.place(placement.selectedId,cell);}}
              onKeyDown={event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();if(placement)void placement.place(placement.selectedId,cell);}}}>
              <polygon points={cellPolygon(cell,oppositePerspective)} />
            </g>)}
            {origin&&previewCells.map(cell=>{const p=cellPosition(cell,oppositePerspective);return p?<line key={cell} className={styles.rollPreview} data-selected={cell===selectedCoreCell} x1={origin.x} y1={origin.y} x2={p.x} y2={p.y}/>:null;})}
            {visiblePlacements.map((placement) => {
              const position = cellPosition(placement.cell, oppositePerspective);
              if (!position) return null;
              const canSelect = selectable && availableCells.has(placement.cell);
              const selected = selectedCoreCell === placement.cell && canSelect;
              const landedColor=landedColors.get(placement.cell);
              const awaitingReveal=showPresentation&&deferredSet.has(placement.cell)&&(phase==="target"||phase==="trace");
              const revealed=!awaitingReveal&&(Boolean(placement.revealed)||Boolean(landedColor)||deferredSet.has(placement.cell));
              return (
                <g
                  key={placement.cell}
                  data-core-cell={placement.cell}
                  data-placement-field-cell={placement.cell}
                  data-native-core-outline="true"
                  onPointerEnter={()=>{if(canSelect)setHoverCore(placement.cell);}}
                  onPointerLeave={()=>setHoverCore(current=>current===placement.cell?"":current)}
                  onFocus={()=>{if(canSelect)setHoverCore(placement.cell);}}
                  onBlur={()=>setHoverCore(current=>current===placement.cell?"":current)}
                  data-bakucore-interactive={canSelect ? "true" : "false"}
                  role={canSelect ? "button" : undefined}
                  tabIndex={canSelect ? 0 : undefined}
                  aria-pressed={canSelect ? selected : undefined}
                  aria-label={`${revealed ? placement.core.name : `Face-down ${placement.core.type} BakuCore`}${canSelect ? ", select as roll target" : ""}`}

                >
                  <title>{revealed ? placement.core.name : `Face-down ${placement.core.type} BakuCore`}</title>
                  <polygon className={styles.coreHit} points={cellPolygon(placement.cell,oppositePerspective)}/>
                  <g className={styles.corePresentation}>
                  <image
                    className={`${styles.matrixCore} ${canSelect ? styles.matrixCoreSelectable : ""} ${landedColor?styles.matrixCoreLanded:""}`}
                    style={landedColor?{"--roll-core-accent":landedColor} as CSSProperties:undefined}
                    href={revealed ? placement.core.art : CORE_BACK_ART[placement.core.type]}
                    x={position.x - MATRIX_CORE_SIZE / 2}
                    y={position.y - MATRIX_CORE_SIZE / 2}
                    width={MATRIX_CORE_SIZE}
                    height={MATRIX_CORE_SIZE}
                    preserveAspectRatio="xMidYMid meet"
                  />
                  <polygon className={styles.coreSelectionOutline} points={Array.from({length:6},(_,i)=>{const a=i*Math.PI/3;return `${position.x+MATRIX_CORE_SIZE/2*Math.cos(a)},${position.y+MATRIX_CORE_SIZE/2*Math.sin(a)}`;}).join(" ")}/>
                  </g>
                </g>
              );
            })}
          </svg>
          {rollSnapshot && showTrace && (phase==="target"||phase==="trace"||phase==="results") ? (
            <RollTraceLayer
              match={rollSnapshot}
              localPlayerId={playerId ?? rollSnapshot.players[0]?.id}
              signature={resultSignature}
              oppositePerspective={oppositePerspective}
              phase={phase}
              reducedMotion={reducedMotion}
            />
          ) : null}
        </>,
        targets.matrixRegion,
      )}
      {targets.playArea && createPortal(
        <>
          {match && preparedTransferCells.length ? (
            <div className={styles.transferLayer} aria-hidden="true">
              {preparedTransferCells.map((cell) => (
                <CoreTransferSprite
                  match={match}
                  playerId={playerId}
                  playArea={targets.playArea!}
                  cell={cell}
                  oppositePerspective={oppositePerspective}
                  active={transferringSet.has(cell)}
                  key={`${resultSignature}:${cell}`}
                />
              ))}
            </div>
          ) : null}
        </>,
        targets.playArea,
      )}

      {targets.actionSlot && primaryAction ? createPortal(
        <button
          type="button"
          className={actionStyles.actionButton}
          data-action={primaryAction}
          data-active="true"
          disabled={busy}
          onClick={primaryAction === "select" ? confirmCoreSelection : confirmPlayerRoll}
        >
          {primaryAction === "select" ? "Select" : "Roll"}
        </button>,
        targets.actionSlot,
      ) : null}

      {targets.playArea&&rollSnapshot&&showPresentation&&phase==="results"&&createPortal(
        <RollResultLayer match={rollSnapshot} playerId={playerId} phase={phase} board={targets.playArea} scope={readOnly&&portalRoot?portalRoot:document} reducedMotion={reducedMotion} dismissResults={readOnly?undefined:dismissRollResults}/>,
        readOnly&&portalRoot?portalRoot:document.body,
      )}
      {error ? <p className={styles.visuallyHidden} role="alert">{error}</p> : null}
      {["target", "reroll"].includes(match?.phase ?? "") && allRollTargetsSelected(match) && !rollReady && !primaryAction ? (
        <span className={styles.visuallyHidden}>{match?.phase === "reroll" ? "Waiting for the Reroll." : "Waiting for the opponent to roll."}</span>
      ) : null}
    </>
  );
}
