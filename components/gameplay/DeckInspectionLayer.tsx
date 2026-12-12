"use client";

import {useBakuCorePresentation} from "./BakuCorePresentation";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { type CardChoices } from "../../lib/game";
import {moveDecisionId,type DecisionCommand} from "./decisionSessionState";
import {clearBoardChoiceHud,publishBoardChoiceHud,type BoardChoiceHudState} from "./boardChoiceHud";
import {useMotionRuntime} from "./animation/core/useMotionRuntime";
import {validateChoices,type ChoiceOption} from "../../lib/rules/choices";
import { readMatchStore, useMatchSelector } from "./matchStore";
import {CardZoneBrowser} from "./CardZoneBrowser";
import {
  deckSearchChoiceCopy,
  isFullDeckSearchField,
  isInspectedDeckPlayCardPlayable,
  renderableDeckInspectionField,
} from "./deckInspectionPresentation";
import { reconcileOrderedIds,reconcileChoiceAnswers } from "./choiceSelectionContinuity";
import {choiceValues,choiceComplete,canToggleTarget,toggleChoice} from "./targetingState";
import {TargetingLayer} from "./TargetingLayer";


function cardOptionById(options: readonly ChoiceOption[], id: string) {
  return options.find((option) => option.id === id);
}

function cardName(option: ChoiceOption) {
  return option.card?.displayName || option.card?.name || option.label;
}

function DeckDecisionHud({session,revision}:{session:BoardChoiceHudState;revision:string}){
  const runtime=useMotionRuntime();
  useLayoutEffect(()=>runtime.schedule({id:runtime.nextId("deck-decision:"+session.id),resource:"gameplay:deck-decision-focus",duration:null,focus:"subtle",essential:true,onFrame:()=>{}}),[runtime,session.id]);
  useLayoutEffect(()=>{publishBoardChoiceHud(session);return()=>clearBoardChoiceHud(session.id);},
    // The revision covers every input that can change callbacks or presentation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session.id,revision]);
  return null;
}

export function DeckInspectionLayer({submit:submitCommand,commandPending}:{submit:DecisionCommand;commandPending:boolean}){
  const {rollPresentationPending}=useBakuCorePresentation();
  const snapshot=useMatchSelector(state=>state),match=snapshot.match;
  const playerId=snapshot.playerId??match?.players[0]?.id;
  const placementBlocked=match?.phase==="placement"||match?.phase==="retract"||match?.phase==="startingPlayer";
  const pending=placementBlocked||rollPresentationPending||match?.phase==="result"||match?.triggerOrders.some(r=>!r.orderedIds)?undefined:match?.pendingChoice;
  const deckField=useMemo(()=>renderableDeckInspectionField(pending?.schema.fields,playerId),[pending,playerId]);
  const searchMode=Boolean(deckField&&isFullDeckSearchField(deckField)),directSelection=deckField?.kind==="deck-card";
  const selectionField=useMemo(()=>directSelection?deckField:pending?.schema.fields.find(field=>
    field.kind==="deck-card"&&field.chooserId===deckField?.chooserId&&(field.deckScope?field.deckScope.kind===deckField?.deckScope?.kind:searchMode?/\bfrom your deck\b/i.test(field.label):/\btop\s+\d+\s+cards?\b/i.test(field.label))
  ),[pending,deckField,searchMode,directSelection]);
  const confirmationField=pending?.schema.fields.find(field=>field.id==="confirmed"&&field.chooserId===deckField?.chooserId);
  const [answers,setAnswers]=useState<CardChoices>({});
  const [orderedIds,setOrderedIds]=useState<string[]>([]),[orderStep,setOrderStep]=useState(false);
  const [localBusy,setBusy]=useState(false),[error,setError]=useState("");
  const busy=localBusy||commandPending;
  const submitting=useRef(false),previous=useRef("");
  const choiceIdentity=JSON.stringify([match?.id,match?.gameNumber,playerId,pending?.id,deckField?.id]);
  const deckOptionIds=useMemo(()=>deckField?.options.map(o=>o.id)??[],[deckField?.options]);
  const selectedIds=useMemo(()=>selectionField?choiceValues(answers,selectionField):[],[answers,selectionField]);
  useLayoutEffect(()=>{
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
    const current=readMatchStore();
    if(current.route!=="match"||current.match?.id!==match.id||current.match.gameNumber!==match.gameNumber||current.match.version!==match.version||current.match.pendingChoice?.id!==pending.id||(current.playerId??current.match.players[0]?.id)!==playerId)return;
    const resolvedOrder=[...selectedIds,...orderedIds.filter(id=>!selectedIds.includes(id))];
    const submitted:CardChoices=confirmationField&&!confirmed?{confirmed:false}:{
      ...(searchMode||directSelection?{}:{orderedCardIds:resolvedOrder}),...answers,...(confirmationField?{confirmed:true}:{})
    };
    try{validateChoices(pending.schema,playerId,submitted);}catch(cause){setError(cause instanceof Error?cause.message:"Complete all required legal choices.");return;}
    submitting.current=true;setBusy(true);setError("");
    try{await submitCommand("choice",{choices:submitted});setBusy(false);}
    catch(cause){if(readMatchStore().match?.pendingChoice?.id===pending.id)setError(cause instanceof Error?cause.message:"The deck choice could not be completed.");setBusy(false);}
    finally{submitting.current=false;}
  };
  const searchCopy=searchMode&&!confirmationField&&!deckField.orderRemainder?deckSearchChoiceCopy(selectionField,selectedIds.length):undefined;
  const label=deckField.orderRemainder&&!orderStep?"Next":inspectedDeckPlay?"Play":searchCopy?.label??(selectionField||allowReorder?"Confirm":"Continue");
  const prompt=orderStep?"Order the remaining cards.":searchCopy?.prompt??selectionField?.label??deckField.label;
  return <>
    {isChooser&&<DeckDecisionHud revision={JSON.stringify([match.version,busy,error,orderStep,orderedIds,answers,canConfirm,allowSkip,selectionActive,label,prompt])} session={{id:choiceIdentity,matchId:match.id,playerId,prompt,sourceName:pending.schema.sourceName,sourceId:pending.schema.sourceId,sourceEffectId:pending.pendingEffectId,presentation:"deck-browser",targetKind:selectionActive?"deck-card":undefined,selectedIds,canBack:orderStep,back:()=>setOrderStep(false),canCancel:false,canConfirm,confirmLabel:label,canDecline:false,secondary:allowSkip?()=>void submit(false):undefined,secondaryLabel:"Skip",busy,error,confirm:()=>void submit(true),cancel:()=>undefined,clearError:()=>setError("")}}/>}
    {isChooser&&selectionActive&&selectionField&&<TargetingLayer session={{id:choiceIdentity,field:selectionField,selected:selectedIds,sourceId:pending.schema.sourceId,sourceEffectId:pending.pendingEffectId,busy,toggle:id=>setAnswers(current=>toggleChoice(current,selectionField,id))}}/>}
    <CardZoneBrowser zone="deck" owner={owner===playerId?"player":"opponent"} targeting={isChooser&&selectionActive}
      cards={visible.flatMap(o=>o.card?[o.card]:[])}
      visibility={mode==="reveal"?"public":"private"} observer={!isChooser} hudControlled={isChooser} busy={busy}
      selection={isChooser&&selectionActive&&selectionField?{selected:selectedIds,eligible:eligibleIds,minimum:selectionField.minimum,maximum:selectionField.maximum,instruction:searchCopy?.prompt??selectionField.label}:undefined}
      showPositions={!searchMode&&!directSelection&&!deckField.orderRemainder}
      order={allowReorder&&isChooser&&(!deckField.orderRemainder||orderStep)?{destination:deckField.deckDestination??"top",move:(id,targetId)=>setOrderedIds(current=>moveDecisionId(current,id,targetId)),reset:()=>setOrderedIds([...deckOptionIds])}:undefined}
      />
  </>;
}
