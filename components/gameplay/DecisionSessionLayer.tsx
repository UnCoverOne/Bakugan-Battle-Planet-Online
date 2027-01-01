"use client";
import {useReflow} from "./animation/useReflow";
import {useLayoutEffect,useMemo,useRef,useState,type ReactNode} from "react";
import {createPortal} from "react-dom";
import type {CardChoices} from "../../lib/game";
import type {ChoiceField} from "../../lib/rules/choices";
import {cardCostBreakdown,cardPaymentModes,maximumPayableEnergy} from "../../lib/rules/costs";
import {publicInteractionCards} from "../../lib/gameplay-interactions";
import {CardToken} from "../cards/CardToken";
import {CardArt} from "../cards/CardArt";
import {OriginalImage} from "../media/OriginalImage";
import {useMotionRuntime} from "./animation/core/useMotionRuntime";
import {useBakuCorePresentation} from "./BakuCorePresentation";
import type {InteractionSource,InteractionFrame} from "./interactionSource";
import {decisionDeckPresentationField,disclosedDeckOptions,isFullDeckSearchField,isTopDeckField,orderedDisclosedDeckOptions,passiveDeckViewerIds,renderableDeckInspectionField} from "./deckInspectionPresentation";
import {CardZoneBrowser} from "./CardZoneBrowser";
import {boardChoicePrompt,usePublishBoardChoiceHud,type BoardChoiceHudState} from "./boardChoiceHud";
import {reconcileChoiceAnswers,reconcileOrderedIds} from "./choiceSelectionContinuity";
import {assignChoice,canToggleTarget,choiceComplete,choiceValues,discardTargetOwners,toggleChoice} from "./targetingState";
import {canCancelCardDecision,canSubmitDecision,completedChoiceAnswers,decisionFields,decisionPresentation,legalNumberOptions,moveDecisionId,nextDecisionField,orderedTriggerIdsForSubmission,type DecisionCommand} from "./decisionSessionState";
import {TargetingLayer} from "./TargetingLayer";
import styles from "./DecisionSessionLayer.module.css";

function Energy(){return <OriginalImage src="/assets/symbols/energy.svg" alt="Energy" width={16} height={16} className={styles.energy}/>;}
function EnergyText({text}:{text:string}){return <>{text.split(/(\[Energy\])/gi).map((part,i)=>/^\[Energy\]$/i.test(part)?<Energy key={i}/>:<span key={i}>{part}</span>)}</>;}
function DecisionPanel({title,children}:{title:string;children:ReactNode}){
  return createPortal(<section className={styles.panel} data-decision-panel="true" aria-label={title}><header>{title}</header><div className={styles.body}>{children}</div></section>,document.body);
}
function NumberControl({field,answers,busy,onChange}:{field:ChoiceField;answers:CardChoices;busy:boolean;onChange:(id:string)=>void}){
  const options=legalNumberOptions(field),selected=choiceValues(answers,field)[0],index=options.indexOf(selected);
  const position=Math.max(0,index);
  return <div className={styles.number} aria-label={field.label}>
    <button type="button" disabled={busy||!options.length||position===0} aria-label="Decrease value" onClick={()=>onChange(options[position-1])}>−</button>
    <output key={selected} data-decision-value>{index<0?"—":selected}{field.id==="xValue"&&<Energy/>}</output>
    <button type="button" disabled={busy||!options.length||index>=options.length-1} aria-label="Increase value" onClick={()=>onChange(options[index+1])}>+</button>
    <select data-select-compact="" aria-label={field.label} disabled={busy||!options.length} value={index<0?"":selected} onChange={event=>onChange(event.target.value)}><option value="" disabled>Choose value</option>{options.map(id=><option key={id} value={id}>{id}</option>)}</select>
    {options.length>2&&<input type="range" aria-label={field.label+" range"} min={0} max={options.length-1} step={1} value={position} disabled={busy} onChange={event=>onChange(options[Number(event.target.value)])}/>}
  </div>;
}
function ReorderList({ids,busy,onMove,render,readOnly=false}:{ids:readonly string[];busy:boolean;onMove:(id:string,target:string)=>void;render:(id:string)=>ReactNode;readOnly?:boolean}){
  const drag=useRef("");
  const list=useReflow<HTMLOListElement>(ids,!readOnly);
  return <ol ref={list} className={styles.order}>{ids.map((id,index)=><li key={id} draggable={!busy&&!readOnly} onDragStart={e=>{drag.current=id;e.dataTransfer.setData("text/plain",id);e.dataTransfer.effectAllowed="move";}} onDragEnd={()=>{drag.current="";}} onDragOver={e=>{if(!busy&&!readOnly)e.preventDefault();}} onDrop={e=>{e.preventDefault();if(!busy&&!readOnly&&drag.current)onMove(drag.current,id);drag.current="";}}>
    <span className={styles.position}>{index+1}</span>{render(id)}
    {!readOnly&&<div className={styles.moves}><button type="button" aria-label={"Move item "+(index+1)+" earlier"} disabled={busy||index===0} onClick={()=>onMove(id,ids[index-1])}>↑</button><button type="button" aria-label={"Move item "+(index+1)+" later"} disabled={busy||index===ids.length-1} onClick={()=>onMove(id,ids[index+1])}>↓</button></div>}
  </li>)}</ol>;
}
/** One live session owns all fields of a compound choice. Pure presentation
 * controls never issue commands; every submission passes GameplayClient's lock. */
export function DecisionSessionLayer({source,match,playerId:seat,submit,commandPending,interactionLocked=false}:InteractionFrame & {source:InteractionSource;submit:DecisionCommand;commandPending:boolean;interactionLocked?:boolean}){
  const runtime=useMotionRuntime();
  const {rollPresentationPending}=useBakuCorePresentation();
  const playerId=seat??match?.players[0]?.id;
  const blocked=!match||["placement","retract","startingPlayer","result"].includes(match.phase)||rollPresentationPending;
  const pending=blocked?undefined:match?.pendingChoice;
  const trigger=blocked?undefined:match?.triggerOrders.find(r=>r.controllerId===playerId&&!r.orderedIds);
  const deck=renderableDeckInspectionField(pending?.schema.fields,playerId);
  const fields=useMemo(()=>pending&&(!deck||deck.chooserId!==playerId)?decisionFields(match,playerId):[],[pending,deck,match,playerId]);
  const key=pending?JSON.stringify([match?.id,match?.gameNumber,playerId,pending.id]):"";
  const triggerKey=trigger?JSON.stringify([match?.id,match?.gameNumber,playerId,trigger.id]):"";
  const [answers,setAnswers]=useState<CardChoices>({}),[completed,setCompleted]=useState<string[]>([]),[ordered,setOrdered]=useState<string[]>([]);
  const [error,setError]=useState(""),[busy,setBusy]=useState(false),[ready,setReady]=useState("");
  const previous=useRef(""),previousTrigger=useRef(""),inFlight=useRef(false);
  const identity=triggerKey||key;
  useLayoutEffect(()=>{
    const fresh=previous.current!==key;previous.current=key;
    setAnswers(old=>{
      let next=fresh?{}:reconcileChoiceAnswers(old,fields);
      for(const field of fields){
        if(field.kind==="deck-order"&&decisionPresentation(field,match,playerId)==="order"&&!choiceValues(next,field).length)next=assignChoice(next,field,field.options.filter(o=>!o.disabled).map(o=>o.id).slice(0,field.maximum));
      }
      return next;
    });
    if(fresh){setCompleted([]);setError("");}
    setReady(key);
  },[key,fields,match,playerId]);
  useLayoutEffect(()=>{
    const fresh=previousTrigger.current!==triggerKey;previousTrigger.current=triggerKey;
    setOrdered(old=>fresh?[...(trigger?.triggerIds??[])].reverse():reconcileOrderedIds(old,[...(trigger?.triggerIds??[])].reverse()));
    if(fresh)setError("");
  },[triggerKey,trigger]);
  const effectiveBusy=busy||commandPending||interactionLocked;
  const resolved=completedChoiceAnswers(fields,answers);
  const completedForPresentation=[...new Set([...completed,...passiveDeckViewerIds(fields,resolved,playerId)])];
  const field=ready===key?nextDecisionField(fields,completedForPresentation,resolved):undefined;
  const presentation=field?decisionPresentation(field,match,playerId):undefined;
  const sourceCard=useMemo(()=>{
    if(!pending||!match)return undefined;
    const own=match.players.find(p=>p.id===playerId)?.hand??[];
    return [...own,...publicInteractionCards(match),...(match.revealedFlip?[match.revealedFlip]:[])].find(c=>c.id===pending.cardId&&c.catalogId!=="hidden"&&!c.art?.includes("/card-back.png"));
  },[pending,match,playerId]);
  const empowerText=sourceCard?.effect.match(/\bEmpower\s*:\s*([\s\S]+)$/i)?.[1]?.replace(/\s+/g," ").trim();
  const empowerCost=field?.id==="empower"&&match&&pending&&sourceCard?cardCostBreakdown(match,pending.controllerId,sourceCard,{...(pending.playRequest?.choices??{}),...resolved,empower:"yes"}).empowerCost:undefined;
  const paymentPreview=field?.id==="xValue"&&match&&pending&&sourceCard&&playerId&&resolved.xValue!==undefined?(()=>{
    const choices={...pending.playRequest?.choices,...resolved};
    const modes=cardPaymentModes(match,pending.controllerId,sourceCard,choices,{forcedFreeBase:pending.playRequest?.forcedFreeBase,capturedValues:pending.playRequest?.valueSnapshots});
    const mode=modes.find(m=>m.id===choices.paymentMode)??(modes.length===1?modes[0]:undefined);
    const available=maximumPayableEnergy(match,pending.controllerId);
    return {available,total:mode?.energyCost};
  })():undefined;
  const cancellable=canCancelCardDecision(pending,playerId);
  const active=Boolean(!blocked&&match&&playerId&&(trigger||field));
  const hudId=active?JSON.stringify([identity,trigger?"triggers":field?.id]):"";
  const selected=field?choiceValues(resolved,field):[];
  const deckView=active&&!trigger?decisionDeckPresentationField(fields,field,completedForPresentation,playerId):undefined;
  const deckViewActive=Boolean(deckView&&field&&deckView.id===field.id);
  const deckSelection=Boolean(deckViewActive&&presentation==="options");
  const deckOrder=Boolean(deckViewActive&&presentation==="order"&&deckView&&!deckView.viewerOnly&&deckView.maximum>0);
  const deckSearch=Boolean(deckView&&isFullDeckSearchField(deckView));
  const deckCards=deckView?((deckSelection||deckSearch)?disclosedDeckOptions(deckView):orderedDisclosedDeckOptions(deckView,choiceValues(resolved,deckView))).flatMap(option=>option.card?[option.card]:[]):[];

  const valid=Boolean(field&&choiceComplete(resolved,field));
  const last=Boolean(field&&fields.every(f=>f===field||completedForPresentation.includes(String(f.id))&&choiceComplete(resolved,f)));
  const canBack=Boolean(completed.length&&!pending?.irreversibleInformation&&!trigger);
  const declineField=fields.find(f=>f.id==="confirmed"&&f.options.some(o=>o.id==="no"&&!o.disabled));
  const allowed=(id:string)=>Boolean(field?.options.some(o=>o.id===id&&!o.disabled));
  const run=async(action:Parameters<DecisionCommand>[0],payload:Record<string,unknown>)=>{
    if(effectiveBusy||inFlight.current||!match||!playerId)return;
    const latest=source.read(),current=latest.match,actor=latest.playerId??current?.players[0]?.id;
    if(latest.route!=="match"||current?.id!==match.id||current.gameNumber!==match.gameNumber||actor!==playerId||current.version!==match.version)return;
    if(action==="order-triggers"? !current.triggerOrders.some(r=>r.id===trigger?.id&&r.controllerId===actor&&!r.orderedIds):current.pendingChoice?.id!==pending?.id)return;
    const generation=source.generation();inFlight.current=true;setBusy(true);setError("");
    try{await submit(action,payload);}catch(cause){const after=source.read().match;if(generation===source.generation()&&after?.id===match.id&&after.gameNumber===match.gameNumber&&(action==="order-triggers"?after.triggerOrders.some(r=>r.id===trigger?.id&&!r.orderedIds):after.pendingChoice?.id===pending?.id))setError(cause instanceof Error?cause.message:"The decision could not be completed.");}
    finally{inFlight.current=false;setBusy(false);}
  };
  const submitAnswers=(next:CardChoices)=>{
    if(!pending||!playerId)return;
    if(!canSubmitDecision(pending,playerId,fields,next)){setError("Complete all required legal choices.");return;}
    void run("choice",{choices:completedChoiceAnswers(fields,next)});
  };
  const advance=(next=resolved)=>{
    if(!field||effectiveBusy||!choiceComplete(next,field))return;
    if(last)submitAnswers(next);
    else{setAnswers(next);setCompleted(old=>[...new Set([...old,String(field.id)])]);setError("");}
  };
  const chooseBinary=(id:string)=>{
    if(!field||!allowed(id)||effectiveBusy)return;
    if(field.id==="confirmed"&&id==="no"){submitAnswers({confirmed:false});return;}
    advance(assignChoice(resolved,field,[id]));
  };
  const confirmOrder=()=>{
    if(!trigger)return;
    const ids=orderedTriggerIdsForSubmission(ordered,trigger.triggerIds);
    if(ids)void run("order-triggers",{requestId:trigger.id,orderedIds:ids});
  };
  const toggle=(id:string)=>{if(!field||effectiveBusy)return;setAnswers(old=>toggleChoice(old,field,id));setError("");};
  const setNumber=(id:string)=>{if(field&&allowed(id)&&!effectiveBusy){setAnswers(old=>assignChoice(old,field,[id]));setError("");}};
  const back=()=>{if(canBack&&!effectiveBusy){setCompleted(old=>old.slice(0,-1));setError("");}};
  const cancel=()=>{if(cancellable)void run("cancel-choice",{});};
  const binary=presentation==="binary"&&!trigger;
  const binaryYes=field?.id==="empower"?"Empower":field?.options.find(o=>o.id==="yes"&&o.label.toLowerCase()!=="yes")?.label??"Activate";
  const binaryNo=field?.id==="empower"?"Without Empower":field?.options.find(o=>o.id==="no"&&o.label.toLowerCase()!=="no")?.label??"Skip";
  const prompt=trigger?"Arrange effects in resolution order.":field?.id==="empower"?("Optional additional effect"+(empowerCost!==undefined?" · "+empowerCost+" Energy":"")):field?presentation==="physical"||presentation==="options"?boardChoicePrompt({sourceName:pending?.schema.sourceName??"",fieldLabel:field.label,targetKind:field.kind,selectedNames:selected,minimum:field.minimum,maximum:field.maximum,complete:valid,canCancel:cancellable}):field.label:"";
  const panel=active&&Boolean(trigger||deckView||presentation==="options"||presentation==="order");
  useLayoutEffect(()=>{if(panel)return runtime.schedule({id:runtime.nextId("decision:"+hudId),resource:"gameplay:decision-focus",duration:null,focus:"subtle",essential:true,onFrame:()=>{}});},[runtime,hudId,panel]);
  // Callback identity is not a presentation change. The session publisher
  // delegates actions to current callbacks without notifying subscribers again.
  const hudSession:BoardChoiceHudState|null=active&&match&&playerId?{
      id:hudId,matchId:match.id,playerId,prompt,sourceId:trigger?undefined:pending?.schema.sourceId,
      sourceName:trigger?"Simultaneous triggers":pending?.schema.sourceName,sourceCard:trigger?undefined:sourceCard,sourceEffectId:trigger?undefined:pending?.pendingEffectId,
      targetKind:!trigger&&(presentation==="physical"||deckSelection)?field?.kind:undefined,field:!trigger&&(presentation==="physical"||deckSelection)?field:undefined,
      selectedIds:selected,discardOwners:discardTargetOwners(field,match,playerId),presentation:trigger?"trigger-order":deckView?"deck-browser":presentation,
      confirmLabel:trigger?"Confirm order":binary?binaryYes:last?presentation==="physical"?"Confirm targets":presentation==="number"&&field?.id==="xValue"?"Confirm X = "+(selected[0]??"—"):"Confirm choice":"Next",
      secondaryLabel:binary?binaryNo:undefined,secondary:binary?()=>chooseBinary("no"):undefined,secondaryDisabled:binary&&!allowed("no"),
      canCancel:cancellable&&!trigger,canConfirm:trigger?Boolean(orderedTriggerIdsForSubmission(ordered,trigger.triggerIds)):binary?allowed("yes"):valid&&(!last||Boolean(pending&&canSubmitDecision(pending,playerId,fields,resolved))),
      canDecline:!trigger&&!binary&&Boolean(declineField),decline:()=>submitAnswers({confirmed:false}),canBack,back,
      controls:!trigger&&field&&presentation==="number"?<><NumberControl field={field} answers={resolved} busy={effectiveBusy} onChange={setNumber}/>{paymentPreview&&<small>Available Energy: {paymentPreview.available}{paymentPreview.total!==undefined?<> · Cost: {paymentPreview.total} · Remaining capacity: {Math.max(0,paymentPreview.available-paymentPreview.total)}</>:<> · Cost depends on payment mode</>}</small>}</>:!trigger&&field?.id==="empower"&&empowerText?<EnergyText text={empowerText}/>:!trigger&&binary?field?.options.find(o=>o.id==="yes")?.description:undefined,
      busy:effectiveBusy,error,confirm:trigger?confirmOrder:binary?()=>chooseBinary("yes"):()=>advance(),cancel,clearError:()=>setError(""),
  }:null;
  usePublishBoardChoiceHud(hudSession,JSON.stringify([match?.version,hudId,field,answers,completed,ordered,error,effectiveBusy,ready,trigger?.id,prompt,valid,last,cancellable,canBack,declineField?.id,paymentPreview,empowerCost,deckView?.id,deckSelection]));
  if(!active||!match||!playerId)return null;
  if(trigger)return <DecisionPanel title="Order triggered effects"><div data-trigger-order="true"><div className={styles.orderLabel}>Resolves first</div><ReorderList ids={ordered.filter(id=>trigger.triggers.some(t=>t.id===id))} busy={effectiveBusy} onMove={(id,target)=>setOrdered(old=>moveDecisionId(old,id,target))} render={id=>{const effect=trigger.triggers.find(t=>t.id===id)!;return <><span className={styles.token}><CardToken card={effect.card}/></span><span className={styles.optionCopy}><strong>{effect.card.displayName||effect.card.name}</strong><small>{effect.effect??effect.card.effect}</small></span></>;}}/><div className={styles.orderLabel}>Resolves last</div></div></DecisionPanel>;
  if(!field)return null;
  const optionsPanel=()=> <div className={styles.options}>{field.options.map(option=><button type="button" key={option.id} aria-pressed={selected.includes(option.id)} disabled={effectiveBusy||!canToggleTarget(field,selected,option.id)} onClick={()=>toggle(option.id)}>{option.card&&<CardArt className={styles.card} src={option.card.art} cardType={option.card.type} alt="" presentation="readable"/>}<span className={styles.optionCopy}><strong>{option.label}</strong>{option.description&&<small>{option.description}</small>}</span></button>)}{!field.options.length&&<p>No legal options available.</p>}</div>;
  if(deckView){
    const deckOwner=deckView.options.find(option=>option.ownerId)?.ownerId??deckView.chooserId;
    const move=(id:string,target:string)=>setAnswers(old=>assignChoice(old,deckView,moveDecisionId(choiceValues(old,deckView),id,target)));
    const reset=()=>setAnswers(old=>assignChoice(old,deckView,deckView.options.filter(option=>!option.disabled).map(option=>option.id).slice(0,deckView.maximum)));
    return <>
      {deckSelection&&<TargetingLayer session={{id:hudId,field,selected,sourceId:pending!.schema.sourceId,sourceEffectId:pending!.pendingEffectId,busy:effectiveBusy,toggle}}/>}
      <CardZoneBrowser zone="deck" owner={deckOwner===playerId?"player":"opponent"} cards={deckCards}
        visibility={deckView.visibility==="public"?"public":"private"} hudControlled busy={effectiveBusy}
        targeting={deckSelection}
        selection={deckSelection?{selected,eligible:new Set(field.options.filter(option=>canToggleTarget(field,selected,option.id)).map(option=>option.id)),minimum:field.minimum,maximum:field.maximum,instruction:field.label}:undefined}
        showPositions={!deckSearch&&isTopDeckField(deckView)}
        order={deckOrder?{destination:deckView.deckDestination??"top",move,reset}:undefined}
        footer={!deckViewActive&&presentation==="options"?<div className={styles.deckOptions} role="group" aria-label={field.label}><strong>{field.label}</strong>{optionsPanel()}</div>:undefined}
      />
    </>;
  }
  if(presentation==="physical")return <TargetingLayer session={{id:hudId,field,selected,sourceId:pending!.schema.sourceId,sourceEffectId:pending!.pendingEffectId,busy:effectiveBusy,toggle}}/>;
  if(presentation==="order")return <DecisionPanel title={field.label}><ReorderList ids={field.maximum===0?field.options.map(o=>o.id):selected} busy={effectiveBusy} readOnly={field.viewerOnly||field.maximum===0} onMove={(id,target)=>setAnswers(old=>assignChoice(old,field,moveDecisionId(selected,id,target)))} render={id=>{const option=field.options.find(o=>o.id===id);return <>{option?.card&&<CardArt className={styles.card} src={option.card.art} cardType={option.card.type} alt="" presentation="readable"/>}<span className={styles.optionCopy}><strong>{option?.label??id}</strong>{option?.description&&<small>{option.description}</small>}</span></>;}}/></DecisionPanel>;
  if(presentation==="options")return <DecisionPanel title={field.label}>{optionsPanel()}</DecisionPanel>;
  return null;
}
