"use client";

import {useBakuCorePresentation} from "./BakuCorePresentation";
import { useEffect, useMemo, useRef, useState } from "react";
import { type CardChoices, type MatchState } from "../../lib/game";
import { dispatchLocalGameAction } from "../../lib/engine/local-command-dispatcher";
import type { ChoiceOption } from "../../lib/rules/choices";
import { writeCoordinatedMatch } from "./MatchStateCoordinator";
import { matchCommandHeaders, readMatchStore, useMatchSelector } from "./matchStore";
import {CardZoneBrowser,ZoneBrowserButton} from "./CardZoneBrowser";
import {
  isFullDeckSearchField,
  isInspectedDeckPlayCardPlayable,
  renderableDeckInspectionField,
} from "./deckInspectionPresentation";
import { reconcileOrderedIds,reconcileChoiceAnswers } from "./choiceSelectionContinuity";
import {choiceValues,choiceComplete,canToggleTarget,toggleChoice} from "./targetingState";
import {TargetingLayer} from "./TargetingLayer";


async function submitChoiceCommand(answers: CardChoices) {
  const current = readMatchStore();
  const match = current.match;
  const playerId = current.playerId ?? match?.players[0]?.id;
  if (!match || !playerId) throw new Error("No active match is available.");
  if (!current.online) {
    writeCoordinatedMatch(dispatchLocalGameAction(match, playerId, "choice", { choices: answers }));
    return;
  }
  const response = await fetch("/api/game", {
    method: "POST",
    cache: "no-store",
    headers: matchCommandHeaders(current),
    body: JSON.stringify({
      action: "choice",
      code: match.code,
      playerId,
      expectedVersion: match.version,
      payload: { choices: answers },
    }),
  });
  const data = await response.json() as { state?: MatchState; error?: string };
  if (data.state) writeCoordinatedMatch(data.state);
  if (!response.ok) throw new Error(data.error ?? "The deck choice could not be recorded.");
}

function cardOptionById(options: readonly ChoiceOption[], id: string) {
  return options.find((option) => option.id === id);
}

function cardName(option: ChoiceOption) {
  return option.card?.displayName || option.card?.name || option.label;
}

function moveValue(values: readonly string[], sourceId: string, targetId: string) {
  const source = values.indexOf(sourceId);
  const target = values.indexOf(targetId);
  if (source < 0 || target < 0 || source === target) return [...values];
  const next = [...values];
  const [moved] = next.splice(source, 1);
  next.splice(target, 0, moved);
  return next;
}

export function DeckInspectionLayer(){
  const {rollPresentationPending}=useBakuCorePresentation();
  const snapshot=useMatchSelector(state=>state),match=snapshot.match;
  const playerId=snapshot.playerId??match?.players[0]?.id;
  const placementBlocked=match?.phase==="placement"||match?.phase==="retract"||match?.phase==="startingPlayer";
  const pending=placementBlocked||rollPresentationPending||match?.phase==="result"?undefined:match?.pendingChoice;
  const deckField=useMemo(()=>renderableDeckInspectionField(pending?.schema.fields,playerId),[pending,playerId]);
  const searchMode=Boolean(deckField&&isFullDeckSearchField(deckField)),directSelection=deckField?.kind==="deck-card";
  const selectionField=useMemo(()=>directSelection?deckField:pending?.schema.fields.find(field=>
    field.kind==="deck-card"&&field.chooserId===deckField?.chooserId&&(field.deckScope?field.deckScope.kind===deckField?.deckScope?.kind:searchMode?/\bfrom your deck\b/i.test(field.label):/\btop\s+\d+\s+cards?\b/i.test(field.label))
  ),[pending,deckField,searchMode,directSelection]);
  const confirmationField=pending?.schema.fields.find(field=>field.id==="confirmed"&&field.chooserId===deckField?.chooserId);
  const [answers,setAnswers]=useState<CardChoices>({});
  const [orderedIds,setOrderedIds]=useState<string[]>([]),[orderStep,setOrderStep]=useState(false);
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const submitting=useRef(false),previous=useRef("");
  const choiceIdentity=(pending?.id??"")+":"+(deckField?.id??"");
  const deckOptionIds=useMemo(()=>deckField?.options.map(o=>o.id)??[],[deckField?.options]);
  const selectedIds=useMemo(()=>selectionField?choiceValues(answers,selectionField):[],[answers,selectionField]);
  useEffect(()=>{
    const fresh=previous.current!==choiceIdentity;previous.current=choiceIdentity;
    setOrderedIds(current=>fresh?[...deckOptionIds]:reconcileOrderedIds(current,deckOptionIds));
    setAnswers(current=>fresh||!selectionField?{}:reconcileChoiceAnswers(current,[selectionField]));
    if(fresh){setOrderStep(false);setError("");submitting.current=false;setBusy(false);}
  },[choiceIdentity,deckOptionIds,selectionField]);
  if(snapshot.route!=="match"||!match||!playerId||!pending||!deckField)return null;
  const isChooser=deckField.chooserId===playerId;
  if(isChooser&&pending.answers[playerId])return null;
  const mode=searchMode?"search":deckField.visibility==="public"?"reveal":"look";
  const owner=deckField.options.find(o=>o.ownerId)?.ownerId??deckField.chooserId;
  const allowReorder=!searchMode&&deckField.kind==="deck-order"&&!deckField.viewerOnly;
  const selectionActive=Boolean(selectionField&&(!deckField.orderRemainder||!orderStep));
  const options=orderedIds.map(id=>cardOptionById(deckField.options,id)).filter((o):o is ChoiceOption=>Boolean(o?.card));
  const displayed=searchMode?[...options].sort((a,b)=>cardName(a).localeCompare(cardName(b))||a.id.localeCompare(b.id)):options;
  const visible=deckField.orderRemainder&&orderStep?displayed.filter(o=>!selectedIds.includes(o.id)):displayed;
  const resolvingEffect=match.batch.find(effect=>effect.id===pending.pendingEffectId);
  const resolvingText=resolvingEffect?.effect??resolvingEffect?.card.effect??"";
  const inspectedDeckPlay=Boolean(confirmationField)&&/may play (?:it|one of (?:them|those cards)) for free/i.test(resolvingText);
  const inspectedCard=selectionField?cardOptionById(displayed,selectedIds[0]??"")?.card:displayed[0]?.card;
  const eligibleIds=new Set(selectionField?.options.filter(o=>canToggleTarget(selectionField,selectedIds,o.id)).map(o=>o.id)??[]);
  const playable=!inspectedDeckPlay||isInspectedDeckPlayCardPlayable(inspectedCard?.type,Boolean(inspectedCard&&eligibleIds.has(inspectedCard.id)));
  const canConfirm=(searchMode||directSelection||orderedIds.length>=deckField.minimum&&orderedIds.length<=deckField.maximum)
    &&(!confirmationField||confirmationField.options.some(o=>o.id==="yes"&&!o.disabled))&&playable
    &&(!selectionField||choiceComplete(answers,selectionField));
  const allowSkip=Boolean(confirmationField?.options.some(o=>o.id==="no"&&!o.disabled));
  const submit=async(confirmed:boolean)=>{
    if(!isChooser||busy||submitting.current||(confirmed?!canConfirm:!allowSkip))return;
    if(confirmed&&deckField.orderRemainder&&!orderStep){setOrderStep(true);return;}
    if(readMatchStore().match?.pendingChoice?.id!==pending.id)return;
    const resolvedOrder=[...selectedIds,...orderedIds.filter(id=>!selectedIds.includes(id))];
    const submitted:CardChoices=confirmationField&&!confirmed?{confirmed:false}:{
      ...(searchMode||directSelection?{}:{orderedCardIds:resolvedOrder}),...answers,...(confirmationField?{confirmed:true}:{})
    };
    submitting.current=true;setBusy(true);setError("");
    try{await submitChoiceCommand(submitted);}
    catch(cause){setError(cause instanceof Error?cause.message:"The deck choice could not be completed.");setBusy(false);}
    finally{submitting.current=false;}
  };
  return <>
    {isChooser&&selectionActive&&selectionField&&<TargetingLayer session={{id:choiceIdentity,field:selectionField,selected:selectedIds,sourceId:pending.schema.sourceId,sourceEffectId:pending.pendingEffectId,busy,toggle:id=>setAnswers(current=>toggleChoice(current,selectionField,id))}}/>}
    <CardZoneBrowser zone="deck" owner={owner===playerId?"player":"opponent"} targeting={isChooser&&selectionActive}
      cards={visible.flatMap(o=>o.card?[o.card]:[])}
      visibility={mode==="reveal"?"public":"private"} observer={!isChooser} busy={busy}
      selection={isChooser&&selectionActive&&selectionField?{selected:selectedIds,eligible:eligibleIds,minimum:selectionField.minimum,maximum:selectionField.maximum,instruction:selectionField.label}:undefined}
      showPositions={!searchMode&&!directSelection&&!deckField.orderRemainder}
      order={allowReorder&&isChooser&&(!deckField.orderRemainder||orderStep)?{destination:deckField.deckDestination??"top",move:(id,targetId)=>setOrderedIds(current=>moveValue(current,id,targetId)),reset:()=>setOrderedIds([...deckOptionIds])}:undefined}
      error={error}
      footer={isChooser&&<>{orderStep&&<ZoneBrowserButton secondary disabled={busy} onClick={()=>setOrderStep(false)}>Back</ZoneBrowserButton>}{allowSkip&&<ZoneBrowserButton secondary disabled={busy} onClick={()=>void submit(false)}>Skip</ZoneBrowserButton>}<ZoneBrowserButton disabled={busy||!canConfirm} onClick={()=>void submit(true)}>{busy?"Resolving…":deckField.orderRemainder&&!orderStep?"Next":inspectedDeckPlay?"Play":selectionField||allowReorder?"Confirm":"Continue"}</ZoneBrowserButton></>}/>
  </>;
}
