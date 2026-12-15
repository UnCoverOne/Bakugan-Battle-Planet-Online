"use client";
import {useEffect,useMemo,useState} from "react";
import type {CardChoices,MatchState} from "../../lib/game";
import type {GameCommand} from "../../lib/engine/types";
import type {ChoiceField} from "../../lib/rules/choices";
import {localChoiceFields,canCancelCardDecision,canSubmitDecision,completedChoiceAnswers,moveDecisionId,orderedTriggerIdsForSubmission} from "../gameplay/decisionSessionState";
import {assignChoice,canToggleTarget,choiceValues,toggleChoice} from "../gameplay/targetingState";
import {placementView} from "../gameplay/corePlacementState";
import {handDiscardRequirement} from "../gameplay/matchHudState";
import {LucideIcon} from "../design-system/LucideIcon";
import {ResponsiveCardImage} from "../gameplay/ResponsiveCardImage";
import type {TestActor} from "../../lib/testing/history";
import {testActions,type TestAction} from "./testActions";
import styles from "./TestExecution.module.css";
type Submit=(actor:TestActor,command:GameCommand)=>void;
function Order({ids,labels,move,disabled=false}:{ids:string[];labels:Record<string,string>;move:(id:string,target:string)=>void;disabled?:boolean}){
 return <ol className={styles.order}>{ids.map((id,i)=><li key={id}><span>{labels[id]??id}</span><button type="button" className={styles.icon} aria-label={"Move item "+(i+1)+" earlier"} disabled={disabled||i===0} onClick={()=>move(id,ids[i-1])}>↑</button><button type="button" className={styles.icon} aria-label={"Move item "+(i+1)+" later"} disabled={disabled||i===ids.length-1} onClick={()=>move(id,ids[i+1])}>↓</button></li>)}</ol>;
}
function ChoiceInput({field,answers,onChange}:{field:ChoiceField;answers:CardChoices;onChange:(c:CardChoices)=>void}){
 const selected=choiceValues(answers,field);
 const options=field.options.filter(o=>!o.disabled);
 if(field.viewerOnly)return <div className={styles.choice}><strong>{field.label}</strong><ol className={styles.order}>{options.map(o=><li key={o.id}>{o.card&&<ResponsiveCardImage src={o.card.art} alt="" cardType={o.card.type}/>}<span>{o.label}</span></li>)}</ol></div>;
 if(field.kind==="deck-order"&&field.minimum===field.maximum&&selected.length===options.length&&selected.length>1)return <div className={styles.choice}><strong>{field.label}</strong><Order ids={selected} labels={Object.fromEntries(options.map(o=>[o.id,o.label]))} move={(id,target)=>onChange(assignChoice(answers,field,moveDecisionId(selected,id,target)))}/></div>;
 return <div className={styles.choice}><strong>{field.label} <small>{field.minimum===field.maximum?field.maximum:field.minimum+"–"+field.maximum}</small></strong>
 {field.maximum===1&&options.length>12&&!options.some(o=>o.card)?<select aria-label={field.label} value={selected[0]??""} onChange={e=>onChange(assignChoice(answers,field,e.target.value?[e.target.value]:[]))}><option value="">Select</option>{options.map(o=><option key={o.id} value={o.id}>{o.label}</option>)}</select>:<div className={styles.options}>{options.map(o=><button type="button" key={o.id} aria-pressed={selected.includes(o.id)} disabled={!canToggleTarget(field,selected,o.id)} onClick={()=>onChange(toggleChoice(answers,field,o.id))}>{o.card&&<ResponsiveCardImage src={o.card.art} alt="" cardType={o.card.type}/>}<span>{o.label}</span></button>)}</div>}
 {field.kind==="deck-order"&&selected.length>1&&<Order ids={selected} labels={Object.fromEntries(options.map(o=>[o.id,o.label]))} move={(id,target)=>onChange(assignChoice(answers,field,moveDecisionId(selected,id,target)))}/>}
 </div>;
}
function Decision({match,actor,submit}:{match:MatchState;actor:"test-a"|"test-b";submit:Submit}){
 const playerId=match.players[actor==="test-a"?0:1].id;
 const pending=match.pendingChoice!,fields=useMemo(()=>localChoiceFields(pending,playerId),[pending,playerId]);
 const [answers,setAnswers]=useState<CardChoices>(()=>{let result:CardChoices={};for(const f of fields)if(f.kind==="deck-order"&&!f.viewerOnly&&f.minimum===f.maximum&&f.maximum===f.options.filter(o=>!o.disabled).length)result=assignChoice(result,f,f.options.filter(o=>!o.disabled).map(o=>o.id));return result;});
 if(!fields.length)return <p className={styles.muted}>Waiting for the other player’s choice.</p>;
 const completed=completedChoiceAnswers(fields,answers),canSubmit=canSubmitDecision(pending,playerId,fields,answers);
 return <><h3>{pending.schema.sourceName}</h3>{fields.filter(f=>answers.confirmed!==false||f.id==="confirmed").map(f=><ChoiceInput key={String(f.id)} field={f} answers={answers} onChange={setAnswers}/>)}<div className={styles.row}>{canCancelCardDecision(pending,playerId)&&<button type="button" className="bb-button bb-button--quiet" onClick={()=>submit(actor,{type:"CANCEL_CARD_CHOICE"})}>Cancel</button>}<button type="button" className="bb-button bb-button--primary" disabled={!canSubmit} onClick={()=>submit(actor,{type:"SUBMIT_CARD_CHOICE",choices:completed})}>Confirm choice</button></div></>;
}
function TriggerOrder({match,actor,submit}:{match:MatchState;actor:"test-a"|"test-b";submit:Submit}){
 const playerId=match.players[actor==="test-a"?0:1].id;
 const trigger=match.triggerOrders.find(r=>r.controllerId===playerId&&!r.orderedIds);
 const [ordered,setOrdered]=useState(()=>[...(trigger?.triggerIds??[])].reverse());
 if(!trigger)return <p className={styles.muted}>Waiting for the other player to order effects.</p>;
 const labels=Object.fromEntries(trigger.triggers.map(t=>[t.id,t.card.displayName]));
 return <><h3>Trigger resolution order</h3><Order ids={ordered} labels={labels} move={(id,target)=>setOrdered(v=>moveDecisionId(v,id,target))}/><button type="button" className="bb-button bb-button--primary" onClick={()=>{const ids=orderedTriggerIdsForSubmission(ordered,trigger.triggerIds);if(ids)submit(actor,{type:"ORDER_TRIGGERS",requestId:trigger.id,orderedIds:ids});}}>Confirm order</button></>;
}
export function TestActionPanel({match,clock,actor,busy,controllerLocked=false,fault,selectedCard,onClose,onSelectActor,onSubmit,error}:{match:MatchState;clock:number;actor:"test-a"|"test-b";busy:boolean;controllerLocked?:boolean;fault?:string;selectedCard:string;onClose:()=>void;onSelectActor:(id:"test-a"|"test-b")=>void;onSubmit:Submit;error:string}){
 const [group,setGroup]=useState(""),[selected,setSelected]=useState(""),[core,setCore]=useState(""),[cell,setCell]=useState(""),[discards,setDiscards]=useState<string[]>([]);
 const p=match.players[actor==="test-a"?0:1];
 const actions=useMemo(()=>fault?[]:testActions(structuredClone(match),actor,clock),[match,actor,clock,fault]);
 const groups=[...new Set(actions.flatMap(a=>a.group?[a.group]:[]))];
 const cardAction=actions.find(a=>a.cardId===selectedCard);
 const currentGroup=group||cardAction?.group||groups[0]||"";
 const grouped=actions.filter(a=>a.group===currentGroup);
 const chosen=grouped.find(a=>a.cardId&&a.cardId===selectedCard&&selected==="")??grouped[Number(selected||"0")];
 const placement=placementView(match,p.id);
 const requirement=!match.pendingChoice&&!match.triggerOrders.some(r=>!r.orderedIds)?handDiscardRequirement(match,p.id):null;
 useEffect(()=>{setGroup("");setSelected("");},[selectedCard]);
 const invoke=(action:TestAction)=>onSubmit(action.actor,action.command);
 return <aside className={styles.panel} aria-label="Test gameplay actions">
 <header><h2>Actions</h2><button className={styles.icon} type="button" aria-label="Close actions" onClick={onClose}><LucideIcon name="x"/></button></header>
 <div className={styles.seats}>{match.players.map((player,i)=><button type="button" key={player.id} disabled={busy} aria-pressed={p.id===player.id} onClick={()=>onSelectActor(i===0?"test-a":"test-b")}>{player.name}{match.priority===player.id?" · Priority":""}</button>)}</div>
 {controllerLocked&&<p className={styles.muted}>Cubbo Bot controls this player. Pause AI to act manually.</p>}
 <fieldset disabled={busy||controllerLocked||Boolean(fault)} className={styles.body}>
 {fault?<p role="alert">Engine suspended: {fault}. Seek to an earlier step.</p>:match.triggerOrders.some(r=>!r.orderedIds)?<TriggerOrder match={match} actor={actor} submit={onSubmit}/>:match.pendingChoice?<Decision match={match} actor={actor} submit={onSubmit}/>:placement?.mine?<>
 <label>BakuCore<select aria-label="BakuCore to place" value={core||placement.items[0]?.core.id||""} onChange={e=>setCore(e.target.value)}>{placement.items.map(i=><option key={i.key} value={i.core.id}>{i.core.type} · {i.core.bonus} B / {i.core.damageBonus} D</option>)}</select></label>
 <label>Cell<select aria-label="Placement cell" value={cell||placement.legalCells[0]||""} onChange={e=>setCell(e.target.value)}>{placement.legalCells.map(c=><option key={c} value={c}>{c}</option>)}</select></label>
 <button type="button" className="bb-button bb-button--primary" disabled={!placement.items.length||!placement.legalCells.length} onClick={()=>onSubmit(actor,{type:"PLACE_CORE",coreId:core||placement.items[0].core.id,cell:cell||placement.legalCells[0]})}>{placement.mode==="return"?"Return Core":"Place Core"}</button></>:requirement?.source==="hand-limit"?<>
 <h3>Discard {requirement.minimum} cards</h3><div className={styles.options}>{p.hand.map(c=><button type="button" key={c.id} aria-pressed={discards.includes(c.id)} disabled={!discards.includes(c.id)&&discards.length>=requirement.maximum} onClick={()=>setDiscards(v=>v.includes(c.id)?v.filter(id=>id!==c.id):[...v,c.id])}><ResponsiveCardImage src={c.art} alt="" cardType={c.type}/><span>{c.displayName}</span></button>)}</div><button type="button" className="bb-button bb-button--primary" disabled={discards.length!==requirement.minimum} onClick={()=>onSubmit(actor,{type:"DISCARD_TO_HAND_LIMIT",cardIds:discards})}>Confirm discard</button></>:<>
 {actions.filter(a=>!a.group).map(a=><button className="bb-button" type="button" key={a.label} onClick={()=>invoke(a)}>{a.label}</button>)}
 {groups.length>0&&<><label>Action<select aria-label="Gameplay action type" value={currentGroup} onChange={e=>{setGroup(e.target.value);setSelected("0");}}>{groups.map(g=><option key={g} value={g}>{g}</option>)}</select></label>
 <label>{currentGroup}<select aria-label="Gameplay action target" value={String(Math.max(0,grouped.indexOf(chosen)))} onChange={e=>setSelected(e.target.value)}>{grouped.map((a,i)=><option key={i} value={i}>{a.label}</option>)}</select></label>
 {chosen&&<button type="button" className="bb-button bb-button--primary" onClick={()=>invoke(chosen)}>{currentGroup==="Play from hand"||currentGroup==="Play from discard"?"Play card":currentGroup==="Roll target"?"Lock target":currentGroup}</button>}</>}
 {!actions.length&&<p className={styles.muted}>No available action for {p.name}. Switch player or inspect the current step.</p>}
 </>}
 </fieldset>
 {error&&<p className={styles.error} role="alert">{error}</p>}
 </aside>;
}
