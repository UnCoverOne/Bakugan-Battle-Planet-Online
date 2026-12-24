"use client";

import {useEffect,useRef,useState} from "react";
import type {GameCard,MatchState} from "../../lib/game";
import {HEX_CELLS} from "../../lib/game";
import {CORES} from "../../lib/data";
import {TEST_EDIT_BAKUGAN_FIELDS,TEST_EDIT_LIMIT,TEST_EDIT_MATCH_FIELDS,TEST_EDIT_PLAYER_FIELDS,TEST_EDIT_RULE_FIELDS,TEST_PHASES,type TestCardLocation,type TestEdit,type TestIntervention} from "../../lib/testing/intervention";
import {ZONE_LABELS,type Seat,type ScenarioZone} from "../../lib/testing/scenario";
import {ResponsiveCardImage} from "../gameplay/ResponsiveCardImage";
import {LucideIcon} from "../design-system/LucideIcon";
import {TestCardCataloguePicker} from "./TestCardCataloguePicker";
import {useInterventionDraft} from "./state-editor/useInterventionDraft";
import styles from "./TestStateEditor.module.css";

type Section="Match"|"Players"|"Cards"|"Bakugan"|"Hide Matrix"|"Effects"|"Advanced";
type Scope="match"|"player"|"bakugan"|"rules";
type Zone=ScenarioZone|"evo"|"gear";
type Target={seat:Seat;zone?:Zone;cardId?:string;bakuganSlot?:number;coreId?:string;picker?:"add"|"replace"|"character"};
const sections:Section[]=["Match","Players","Cards","Bakugan","Hide Matrix","Effects","Advanced"];
const readable=(s:string)=>s.replace(/([a-z])([A-Z])/g,"$1 $2").replace(/([a-z])([0-9])/g,"$1 $2");
const short=(v:unknown)=>{const s=JSON.stringify(v);return s===undefined?"undefined":s.length>100?s.slice(0,97)+"…":s;};
const location=(zone:Zone,slot:number):TestCardLocation=>zone==="evo"||zone==="gear"?{zone,slot}:{zone};
const zoneName=(zone:Zone)=>zone==="evo"?"Evolutions":zone==="gear"?"Baku-Gear":ZONE_LABELS[zone];
const zoneCards=(match:MatchState,seat:Seat,zone:Zone,slot:number):GameCard[]=>{
 const player=match.players[seat==="A"?0:1],bakugan=player.bakugan[slot];
 switch(zone){
  case "hand":return player.hand;
  case "deck":return player.deckCards;
  case "discard":return player.discard;
  case "energy":return player.energyZone;
  case "heroes":return player.heroes;
  case "evo":return bakugan.evoStack;
  case "gear":return bakugan.bakuGear??[];
 }
};
const resolveCardLocation=(match:MatchState,id:string):{seat:Seat;zone:Zone;slot:number}|null=>{
 for(const seat of ["A","B"] as const)for(const slot of [0,1,2])for(const zone of ["hand","deck","discard","energy","heroes","evo","gear"] as const){
  if(zoneCards(match,seat,zone,slot).some(card=>card.id===id))return {seat,slot,zone};
 }
 return null;
};
const findCard=(match:MatchState,id:string)=>match.players.flatMap(p=>[...p.hand,...p.deckCards,...p.discard,...p.energyZone,...p.heroes,...p.bakugan.flatMap(b=>[...b.evoStack,...b.bakuGear??[]])]).find(c=>c.id===id);
const describe=(e:TestEdit,match:MatchState):{title:string;detail:string}=>{
 switch(e.type){
  case "set":{
   const player=e.seat?match.players[e.seat==="A"?0:1]:match.players[0];
   const before=e.scope==="match"?match:e.scope==="rules"?match.rules:e.scope==="player"?player:player.bakugan[e.slot??0];
   const original=(before as Record<string,unknown>|undefined)?.[e.field]??null;
   return {title:readable(e.field),detail:(e.scope==="player"||e.scope==="bakugan"?"Player "+e.seat+" · ":"")+(e.scope==="bakugan"?"Bakugan "+((e.slot??0)+1)+" · ":"")+short(original)+" → "+short(e.value)};
  }
  case "adjust":return {title:readable(e.stat)+" adjustment",detail:(e.amount>=0?"+":"")+e.amount+" · "+match.players.flatMap(p=>p.bakugan).find(b=>b.id===e.bakuganId)?.name};
  case "move-card":return {title:"Move / reorder card",detail:(findCard(match,e.cardId)?.displayName??"Physical card")+" → "+zoneName(e.to.zone)+(e.index===undefined?"":" · index "+e.index)};
  case "add-card":return {title:"Add cards",detail:e.catalogId+" × "+(e.quantity??1)+" → "+zoneName(e.to.zone)+" · Player "+e.seat};
  case "replace-card":return {title:"Replace printing",detail:(findCard(match,e.cardId)?.displayName??e.cardId)+" → "+e.catalogId};
  case "remove-card":return {title:"Remove card",detail:findCard(match,e.cardId)?.displayName??e.cardId};
  case "duplicate-card":return {title:"Duplicate card",detail:(findCard(match,e.cardId)?.displayName??e.cardId)+" × "+(e.quantity??1)};
  case "clear-zone":return {title:"Clear "+zoneName(e.zone.zone),detail:"Player "+e.seat};
  case "replace-bakugan":return {title:"Replace Character",detail:"Player "+e.seat+" · slot "+(e.slot+1)+" → "+e.catalogId};
  case "replace-core":return {title:"Change Core printing",detail:"Player "+e.seat+" · Core "+(e.slot+1)+" → "+e.catalogId};
  case "move-core":return {title:"Move BakuCore",detail:e.coreId+" → "+e.cell};
  case "attach-core":return {title:e.bakuganId?"Attach BakuCore":"Detach BakuCore",detail:e.coreId+(e.bakuganId?" → "+e.bakuganId:"")};
 }
};
export function TestStateEditor({match,cursor,busy,error,onClose,onApply,initialTarget,onUndo,canUndo}:{
 match:MatchState;cursor:number;busy:boolean;error:string;onClose:()=>void;onApply:(edit:TestIntervention)=>Promise<boolean>;initialTarget?:Target|null;onUndo?:()=>void;canUndo?:boolean;
}){
 const cardFocus=initialTarget?.cardId?resolveCardLocation(match,initialTarget.cardId):null;
 const initialSection:Section=initialTarget?.picker==="character"?"Bakugan":initialTarget?.zone||initialTarget?.cardId?"Cards":initialTarget?.bakuganSlot!==undefined?"Bakugan":initialTarget?.coreId?"Hide Matrix":"Match";
 const dialogRef=useRef<HTMLElement|null>(null);
 const [section,setSection]=useState<Section>(initialSection);
 const quick=Boolean(initialTarget?.zone||initialTarget?.cardId)&&initialTarget?.picker!=="character";
 const [cardMenu,setCardMenu]=useState<string|null>(null);
 const [menuPosition,setMenuPosition]=useState({x:0,y:0});
 const [applying,setApplying]=useState(false);
 const [seat,setSeat]=useState<Seat>(cardFocus?.seat??initialTarget?.seat??"A");
 const [slot,setSlot]=useState(cardFocus?.slot??initialTarget?.bakuganSlot??0);
 const [zone,setZone]=useState<Zone>(cardFocus?.zone??initialTarget?.zone??"hand");
 const [cardId,setCardId]=useState(initialTarget?.cardId??"");
 const [destination,setDestination]=useState<Zone>("hand");
 const [destinationSlot,setDestinationSlot]=useState(initialTarget?.bakuganSlot??0);
 const [destinationIndex,setDestinationIndex]=useState("");
 const [cardSearch,setCardSearch]=useState("");
 const [dragId,setDragId]=useState<string|null>(null);
 const [picker,setPicker]=useState<"add"|"replace"|"character"|null>(initialTarget?.picker??null);
 const [coreId,setCoreId]=useState(initialTarget?.coreId??match.placements[0]?.core.id??"");
 const [cell,setCell]=useState(match.placements[0]?.cell??"");
 const [holder,setHolder]=useState("");
 const [coreReplacement,setCoreReplacement]=useState("");
 const [placing,setPlacing]=useState(false);
 const [scope,setScope]=useState<Scope>("match");
 const [field,setField]=useState<string>("pendingDamage");
 const [json,setJson]=useState("0");
 const [name,setName]=useState("Administrator adjustment");
 const [modifierInputs,setModifierInputs]=useState<Record<string,string>>({});
 const [confirmation,setConfirmation]=useState<"discard"|"clear-zone"|null>(null);
 const {pending,setPending,preview,message,setMessage,stageBatch,stage,stageSet:stageSetWithTarget,stagedValue:stagedValueWithTarget}=useInterventionDraft(match);
 const view=preview.value;
 const player=view.players[seat==="A"?0:1];
 const bakugan=player.bakugan[slot];
 const cards=zoneCards(view,seat,zone,slot);
 const selected=cards.find(c=>c.id===cardId)??cards[0];
 const filtered=cards.map((card,index)=>({card,index})).filter(({card})=>!cardSearch||card.displayName.toLowerCase().includes(cardSearch.toLowerCase()));
 const selectedCore=view.placements.find(c=>c.core.id===coreId)??view.placements[0];
 const allBakugan=view.players.flatMap(p=>p.bakugan);
 const fields=scope==="match"?TEST_EDIT_MATCH_FIELDS:scope==="player"?TEST_EDIT_PLAYER_FIELDS:scope==="bakugan"?TEST_EDIT_BAKUGAN_FIELDS:TEST_EDIT_RULE_FIELDS;
 const stagedValue=<T,>(targetScope:Scope,key:string,defaultValue:T,targetSeat=seat,targetSlot=slot):T=>
  stagedValueWithTarget(targetScope,key,defaultValue,targetSeat,targetSlot);
 const stageSet=(targetScope:Scope,key:string,value:unknown,targetSeat=seat,targetSlot=slot)=>
  stageSetWithTarget(targetScope,key,value,targetSeat,targetSlot);
 const number=(targetScope:"match"|"player"|"bakugan",key:string,base:number,min:number,max:number)=>{
  const value=stagedValue(targetScope,key,base);
  return <input key={targetScope+key+seat+slot+":"+cursor+":"+value} type="number" step={1} min={min} max={max} defaultValue={value} aria-label={readable(key)} onBlur={event=>{
   const n=event.currentTarget.valueAsNumber;
   if(Number.isSafeInteger(n)&&n>=min&&n<=max){if(n!==value)stageSet(targetScope,key,n);}
   else{event.currentTarget.value=String(value);setMessage("Enter a whole number between "+min+" and "+max+".");}
  }}/>;
 };
 const toggle=(targetScope:"player"|"bakugan",key:string,base:boolean)=><label className={styles.toggle}><span>{readable(key)}</span><input type="checkbox" checked={stagedValue(targetScope,key,base)} onChange={event=>stageSet(targetScope,key,event.target.checked)}/></label>;
 const requestClose=()=>{if(pending.length)setConfirmation("discard");else onClose();};
 useEffect(()=>{
  const previous=document.activeElement;
  dialogRef.current?.querySelector<HTMLButtonElement>('button[aria-label="Close state editor"]')?.focus();
  return()=>{if(previous instanceof HTMLElement&&previous.isConnected)previous.focus();};
 },[]);
 useEffect(()=>{
  const handle=(event:KeyboardEvent)=>{
   if(picker)return;
   if(event.key==="Escape"&&cardMenu){event.preventDefault();setCardMenu(null);return;}
   if(confirmation){
    if(event.key==="Escape"){event.preventDefault();setConfirmation(null);return;}
    if(event.key==="Tab"){
     const buttons=dialogRef.current?.querySelectorAll<HTMLButtonElement>("[data-confirm-action] button");
     if(buttons?.length){const first=buttons[0],last=buttons[buttons.length-1];if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}}
    }
    return;
   }
   if(event.key==="Escape"){event.preventDefault();requestClose();return;}
   if(event.key!=="Tab"||!dialogRef.current)return;
   const targets=Array.from(dialogRef.current.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex="-1"])'))
    .filter(node=>node.getClientRects().length>0);
   if(!targets.length)return;
   const first=targets[0],last=targets[targets.length-1];
   if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
   else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
  };
  window.addEventListener("keydown",handle);return()=>window.removeEventListener("keydown",handle);
 },[picker,pending.length,onClose,confirmation,cardMenu]); // eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>{setCell(selectedCore?.cell??"");setHolder(selectedCore?.attachedTo??"");setCoreReplacement("");},[selectedCore?.core.id,selectedCore?.cell,selectedCore?.attachedTo]);
 useEffect(()=>{
  const target=scope==="match"?view:scope==="rules"?view.rules:scope==="player"?player:bakugan;
  setJson(JSON.stringify((target as Record<string,unknown>|undefined)?.[field]??null,null,2));
 },[scope,field,seat,slot,view]); // eslint-disable-line react-hooks/exhaustive-deps
 const apply=async()=>{
  if(!pending.length||busy||preview.error)return;
  try{const ok=await onApply({label:name.trim()||"Administrator adjustment",edits:pending});if(ok){setPending([]);onClose();}else setMessage("The intervention was not applied. Review the error and staged changes.");}
  catch(cause){setMessage(cause instanceof Error?cause.message:"Intervention rejected.");}
 };
 const commitCards=async(edits:TestEdit[],label:string)=>{
  if(!quick)return stageBatch(edits);
  if(busy||applying)return false;
  setApplying(true);setMessage("");
  try{const ok=await onApply({label,edits});if(!ok)setMessage("Change could not be applied.");return ok;}catch(cause){setMessage(cause instanceof Error?cause.message:"Change rejected.");return false;}finally{setApplying(false);}
 };
 const moveCard=(id:string,target:TestCardLocation,index?:number)=>void commitCards([{type:"move-card",seat,cardId:id,to:target,...(index===undefined?{}:{index})}],"Move / reorder card");
 const shuffleZone=()=>{
  const order=[...cards];
  for(let i=order.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[order[i],order[j]]=[order[j],order[i]];}
  const current=cards.map(c=>c.id),edits:TestEdit[]=[];
  order.forEach((card,index)=>{const from=current.indexOf(card.id);if(from!==index){current.splice(from,1);current.splice(index,0,card.id);edits.push({type:"move-card",seat,cardId:card.id,to:location(zone,slot),index});}});
  if(edits.length>TEST_EDIT_LIMIT){setMessage("Shuffle exceeds the intervention operation limit.");return;}
  if(edits.length)void commitCards(edits,"Shuffle "+zoneName(zone));
 };
 useEffect(()=>{if(!cardMenu)return;const dismiss=(event:PointerEvent)=>{if(event.target instanceof Element&&!event.target.closest("."+styles.cardContext))setCardMenu(null);};document.addEventListener("pointerdown",dismiss);return()=>document.removeEventListener("pointerdown",dismiss);},[cardMenu]);
 const nextLocation=location(destination,destinationSlot);
 const clearZone=()=>{if(cards.length){if(quick)void commitCards([{type:"clear-zone",seat,zone:location(zone,slot)}],"Clear "+zoneName(zone));else setConfirmation("clear-zone");}};
 const acceptConfirmation=()=>{
  if(confirmation==="discard"){setConfirmation(null);onClose();return;}
  if(confirmation==="clear-zone")stage({type:"clear-zone",seat,zone:location(zone,slot)});
  setConfirmation(null);
 };
 const setModifier=(stat:"power"|"damage"|"FrostStrike"|"DoubleStrike"|"ShadowStrike")=>{
  const value=Number(modifierInputs[stat]??"0");
  if(!Number.isSafeInteger(value)||!value||value< -10000||value>10000){setMessage("Enter a nonzero whole-number adjustment between -10,000 and 10,000.");return;}
  if(stage({type:"adjust",bakuganId:bakugan.id,stat,amount:value}))setModifierInputs(old=>({...old,[stat]:"0"}));
 };
 const zoneList=(["hand","deck","discard","energy","heroes","evo","gear"] as const);
 const sectionDescription:Record<Section,string>={
  Match:"Set the phase, active player and turn counters without progressing the engine.",
  Players:"Compare both players and adjust energy, selections and turn flags.",
  Cards:"Inspect physical cards and manage zones, printings, order and attachments.",
  Bakugan:"Edit Characters, rolling characteristics and administrator-only modifiers.",
  "Hide Matrix":"Select a placed BakuCore, then relocate, swap, replace or attach it.",
  Effects:"Inspect pending resolution work and make deliberate test-only adjustments.",
  Advanced:"Edit allow-listed engine fields using validated JSON. For complex diagnostic cases."
 };
 return <div className={styles.shell} role="presentation">
  <button type="button" className={styles.backdrop} aria-label="Dismiss state editor backdrop" onClick={requestClose}/>
  <aside ref={dialogRef} className={styles.dialog} data-quick-zone={quick||undefined} role="dialog" aria-modal="true" aria-labelledby="test-state-editor-heading">
   <header className={styles.header}>
    <div><span className={styles.eyebrow}>Testing Area / Intervention workspace</span><h2 className={styles.heading} id="test-state-editor-heading">{quick?"Edit "+zoneName(zone):"Edit Current State"}</h2><p className={styles.subheading}>{quick?`Player ${seat} · ${cards.length} cards · Changes apply immediately`:`Paused at step ${cursor} · Preview changes before creating a new timeline branch`}</p></div>
    {quick&&<><button type="button" className="bb-button" disabled={busy||applying||!canUndo} onClick={onUndo}>Undo</button><button type="button" className="bb-button" disabled={busy||applying||cards.length<2} onClick={shuffleZone}>Shuffle</button><button type="button" className="bb-button bb-button--primary" disabled={busy||applying} onClick={()=>setPicker("add")}>Add from catalogue</button></>}
    <button className={styles.close} type="button" aria-label="Close state editor" onClick={requestClose}><LucideIcon name="x"/></button>
   </header>
   <div className={styles.layout}>
    {!quick&&<nav className={styles.navigation} aria-label="Editor sections">{sections.map((s,i)=><button type="button" key={s} className={styles.navButton} aria-label={s} aria-current={section===s?"page":undefined} onClick={()=>{setSection(s);setMessage("");}}><span>{s}</span><span className={styles.navIndex}>{String(i+1).padStart(2,"0")}</span></button>)}</nav>}
    <main className={styles.workspace}>
     <h3 className={styles.sectionHeading}>{section}</h3><p className={styles.description}>{sectionDescription[section]}</p>
     {section==="Match"&&<>
      <div className={styles.metrics}>
       <div className={styles.metric}><span className={styles.metricValue}>{view.turn}</span><span className={styles.metricLabel}>Turn</span></div>
       <div className={styles.metric}><span className={styles.metricValue}>{readable(view.phase)}</span><span className={styles.metricLabel}>Phase</span></div>
       <div className={styles.metric}><span className={styles.metricValue}>{view.pendingDamage}</span><span className={styles.metricLabel}>Pending damage</span></div>
      </div>
      <section className={styles.group}><h4 className={styles.groupTitle}>Turn control</h4>
       <div className={styles.fields}>
        <label className={styles.field}>Turn {number("match","turn",match.turn,0,100000)}</label>
        <label className={styles.field}>Phase<select aria-label="Game phase" value={view.phase} onChange={e=>stageSet("match","phase",e.target.value)}>{TEST_PHASES.map(phase=><option key={phase} value={phase}>{readable(phase)}</option>)}</select></label>
        <label className={styles.field}>Priority<select value={view.priority} onChange={e=>stageSet("match","priority",e.target.value)}>{view.players.map((p,i)=><option key={p.id} value={p.id}>Player {i+1} · {p.name}</option>)}</select></label>
        <label className={styles.field}>Starting player<select value={view.startingPlayer} onChange={e=>stageSet("match","startingPlayer",e.target.value)}>{view.players.map((p,i)=><option key={p.id} value={p.id}>Player {i+1} · {p.name}</option>)}</select></label>
        <label className={styles.field}>Pending damage{number("match","pendingDamage",match.pendingDamage,0,100000)}</label>
       </div>
      </section>
      <p className={styles.note}>Pending choices, trigger orders and other resolution state are available under <strong>Effects</strong> and <strong>Advanced</strong>.</p>
     </>}
     {(["Players","Cards","Bakugan"] as Section[]).includes(section)&&<div className={styles.seatSwitch} role="group" aria-label="Choose player">{view.players.map((p,i)=>{const s:Seat=i===0?"A":"B";return <button key={p.id} type="button" aria-pressed={seat===s} onClick={()=>{setSeat(s);setCardId("");setSlot(0);setModifierInputs({});}}><span>Player {s} · {p.energy} Energy</span><small>{p.name} · {p.deckCards.length} deck cards</small></button>;})}</div>}
     {section==="Players"&&<>
      <div className={styles.metrics}>
       <div className={styles.metric}><span className={styles.metricValue}>{player.energy}</span><span className={styles.metricLabel}>Floating Energy</span></div>
       <div className={styles.metric}><span className={styles.metricValue}>{player.hand.length}</span><span className={styles.metricLabel}>Hand cards</span></div>
       <div className={styles.metric}><span className={styles.metricValue}>{player.deckCards.length}</span><span className={styles.metricLabel}>Deck cards</span></div>
      </div>
      <section className={styles.group}><h4 className={styles.groupTitle}>Player {seat} · {player.name}</h4>
       <div className={styles.fields}><label className={styles.field}>Floating Energy {number("player","energy",match.players[seat==="A"?0:1].energy,0,1000)}</label>
        <label className={styles.field}>Selected Bakugan<select value={view.selected[player.id]??""} onChange={e=>stageSet("match","selected",{...view.selected,[player.id]:e.target.value})}><option value="">None</option>{player.bakugan.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        <div className={styles.full}>{toggle("player","energizedThisTurn",Boolean(player.energizedThisTurn))}{toggle("player","ready",Boolean(player.ready))}{toggle("player","connected",Boolean(player.connected))}</div>
       </div>
      </section>
      <section className={styles.group}><h4 className={styles.groupTitle}>Physical zones</h4>
       <div className={styles.metrics}>{(["hand","deck","discard","energy","heroes"] as const).map(z=><button type="button" key={z} className={styles.metric} onClick={()=>{setZone(z);setSection("Cards");}} style={{textAlign:"left",color:"inherit",cursor:"pointer"}}><span className={styles.metricValue}>{zoneCards(view,seat,z,slot).length}</span><span className={styles.metricLabel}>{zoneName(z)}</span></button>)}</div>
      </section>
      <p className={styles.note}>For deck ordering, charged energy orientation and individual physical cards, open <strong>Cards</strong>.</p>
     </>}
     {section==="Cards"&&<>
      <div className={styles.zoneNav} role="group" aria-label="Card zones">{zoneList.map(z=><button type="button" key={z} aria-pressed={zone===z} onClick={()=>{setZone(z);setCardId("");setCardSearch("");setCardMenu(null);}} onDragOver={event=>{if(dragId)event.preventDefault();}} onDrop={event=>{event.preventDefault();if(dragId){moveCard(dragId,location(z,slot));setDragId(null);}}}>{zoneName(z)} <span>{zoneCards(view,seat,z,slot).length}</span></button>)}</div>
      {(zone==="evo"||zone==="gear")&&<label className={styles.field} style={{marginBottom:14}}>Attached to Bakugan<select value={slot} onChange={e=>{setSlot(Number(e.target.value));setCardId("");}}>{player.bakugan.map((b,i)=><option key={b.id} value={i}>{i+1}. {b.name}</option>)}</select></label>}
      <section className={styles.group}><h4 className={styles.groupTitle}>{zoneName(zone)} · {cards.length} physical cards</h4>
       <label className={styles.field} style={{marginBottom:12}}>Find in this zone<input type="search" value={cardSearch} placeholder="Filter by card name…" onChange={e=>setCardSearch(e.target.value)}/></label>
       {filtered.length?<div className={styles.cardGrid} role="group" aria-label={zoneName(zone)+" cards"}>{filtered.map(({card,index})=><button type="button" key={card.id} className={styles.cardTile} aria-pressed={selected?.id===card.id} aria-label={"Select "+card.displayName+", position "+(index+1)} draggable onDragStart={()=>setDragId(card.id)} onDragEnd={()=>setDragId(null)} onDragOver={event=>{if(dragId&&dragId!==card.id)event.preventDefault();}} onDrop={event=>{event.preventDefault();if(dragId&&dragId!==card.id)moveCard(dragId,location(zone,slot),index);setDragId(null);}} onContextMenu={event=>{event.preventDefault();setCardId(card.id);setMenuPosition({x:Math.max(8,Math.min(event.clientX,window.innerWidth-220)),y:Math.max(8,Math.min(event.clientY,window.innerHeight-270))});setCardMenu(card.id);}} onClick={()=>{setCardId(card.id);setCardMenu(null);}}><ResponsiveCardImage src={card.art??""} alt="" cardType={card.type}/><span className={styles.cardIndex}>#{index+1}</span><span className={styles.cardName}>{card.displayName}</span></button>)}</div>:<p className={styles.empty}>{cards.length?"No cards match that search.":"This zone is empty. Add cards from the catalogue."}</p>}
       {cardMenu&&cards.some(c=>c.id===cardMenu)&&<div className={styles.cardContext} style={{left:menuPosition.x,top:menuPosition.y}} role="group" aria-label="Card context actions"><button type="button" className="bb-button" onClick={()=>{void commitCards([{type:"duplicate-card",seat,cardId:cardMenu}],"Duplicate card");setCardMenu(null);}}>Duplicate</button><button type="button" className="bb-button" onClick={()=>{setPicker("replace");setCardMenu(null);}}>Replace</button><button type="button" className="bb-button" onClick={()=>{moveCard(cardMenu,location(zone,slot),0);setCardMenu(null);}}>Move to top</button><button type="button" className="bb-button" onClick={()=>{moveCard(cardMenu,location(zone,slot));setCardMenu(null);}}>Move to bottom</button><label className={styles.field}>Move to<select value="" onChange={e=>{if(e.target.value){moveCard(cardMenu,location(e.target.value as Zone,slot));setCardMenu(null);}}}><option value="">Choose zone</option>{zoneList.filter(z=>z!==zone).map(z=><option key={z} value={z}>{zoneName(z)}</option>)}</select></label><button type="button" className="bb-button" onClick={()=>{void commitCards([{type:"remove-card",seat,cardId:cardMenu}],"Delete card");setCardMenu(null);}}>Delete</button><button type="button" className="bb-button" onClick={()=>setCardMenu(null)}>Cancel</button></div>}
       <div className={styles.actionRow}>{!quick&&<button type="button" className="bb-button bb-button--primary" onClick={()=>setPicker("add")}>Add from catalogue</button>}<button type="button" className={"bb-button "+styles.danger} disabled={!cards.length} onClick={clearZone}>Clear zone…</button></div>
      </section>
      {selected&&<section className={styles.group}><h4 className={styles.groupTitle}>Selected · {selected.displayName}</h4>
       <div className={styles.fields}>
        <label className={styles.field}>Move to zone<select value={destination} onChange={e=>setDestination(e.target.value as Zone)}>{zoneList.map(z=><option key={z} value={z}>{zoneName(z)}</option>)}</select></label>
        {(destination==="evo"||destination==="gear")&&<label className={styles.field}>Destination Bakugan<select value={destinationSlot} onChange={e=>setDestinationSlot(Number(e.target.value))}>{player.bakugan.map((b,i)=><option value={i} key={b.id}>{i+1}. {b.name}</option>)}</select></label>}
        <label className={styles.field}>Insert index (0 = top/front)<input type="number" min={0} max={100} value={destinationIndex} onChange={e=>setDestinationIndex(e.target.value)} placeholder="Append to end"/></label>
        {zone==="energy"&&<div className={styles.full}><label className={styles.toggle}>Uncharged Energy card<input type="checkbox" checked={(player.unchargedEnergyIds??[]).includes(selected.id)} onChange={e=>{
         const ids=player.unchargedEnergyIds??[];
         void commitCards([{type:"set",scope:"player",seat,field:"unchargedEnergyIds",value:e.target.checked?[...new Set([...ids,selected.id])]:ids.filter(id=>id!==selected.id)}],"Change energy orientation");
        }}/></label></div>}
       </div>
       <div className={styles.actionRow}>
        <button type="button" className="bb-button" onClick={()=>{
         const raw=destinationIndex.trim(),n=raw?Number(raw):undefined;
         if(n!==undefined&&(!Number.isSafeInteger(n)||n<0||n>100)){setMessage("Enter a destination index from 0 to 100.");return;}
         moveCard(selected.id,nextLocation,n);
        }}>{quick?"Move / reorder":"Stage move / reorder"}</button>
        <button type="button" className="bb-button" onClick={()=>setPicker("replace")}>Replace printing…</button>
        <button type="button" className="bb-button" onClick={()=>void commitCards([{type:"duplicate-card",seat,cardId:selected.id}],"Duplicate card")}>Duplicate</button>
        <button type="button" className={"bb-button "+styles.danger} onClick={()=>void commitCards([{type:"remove-card",seat,cardId:selected.id}],"Delete card")}>Remove</button>
       </div>
       <p className={styles.note}>Drag cards to reorder or move to another zone; keyboard users can use the destination and index controls. Physical IDs remain stable across moves and replacements.</p>
      </section>}
     </>}
     {section==="Bakugan"&&<>
      <div className={styles.bakuganGrid} role="group" aria-label="Choose Bakugan">{player.bakugan.map((b,i)=><button key={b.id} type="button" className={styles.bakuganTile} aria-pressed={slot===i} onClick={()=>setSlot(i)}><ResponsiveCardImage src={b.character.art??""} alt="" cardType={b.character.type}/><span>{i+1}. {b.name}</span><small>{b.open?"Open":"Closed"} · {b.bPower} B / {b.damage} D</small></button>)}</div>
      <section className={styles.group}><h4 className={styles.groupTitle}>Character · {bakugan.name}</h4>
       <div className={styles.actionRow}><button type="button" className="bb-button" onClick={()=>setPicker("character")}>Replace Character from catalogue…</button><button type="button" className="bb-button" onClick={()=>{setZone("evo");setSection("Cards");}}>Evolutions ({bakugan.evoStack.length})</button><button type="button" className="bb-button" onClick={()=>{setZone("gear");setSection("Cards");}}>Baku-Gear ({bakugan.bakuGear?.length??0})</button></div>
       {toggle("bakugan","open",bakugan.open)}
       {toggle("bakugan","fused",Boolean(bakugan.fused))}
       <div className={styles.fields}>
        <label className={styles.field}>Roll accuracy (%) {number("bakugan","rollAccuracy",bakugan.rollAccuracy,0,100)}</label>
        <label className={styles.field}>Double BakuCore chance (%) {number("bakugan","doubleCoreChance",bakugan.doubleCoreChance,0,100)}</label>
       </div>
      </section>
      <section className={styles.group}><h4 className={styles.groupTitle}>Administrator adjustments</h4>
       <div className={styles.metrics}><div className={styles.metric}><span className={styles.metricValue}>{bakugan.bPower}</span><span className={styles.metricLabel}>Base B-Power</span></div><div className={styles.metric}><span className={styles.metricValue}>{bakugan.damage}</span><span className={styles.metricLabel}>Base damage</span></div><div className={styles.metric}><span className={styles.metricValue}>{bakugan.heldCoreCells.length}</span><span className={styles.metricLabel}>Held cores</span></div></div>
       {(["power","damage","FrostStrike","DoubleStrike","ShadowStrike"] as const).map(stat=><div key={stat} className={styles.modifier}><strong>{readable(stat)}</strong><input type="number" aria-label={stat+" modifier"} min={-10000} max={10000} value={modifierInputs[stat]??"0"} onChange={e=>setModifierInputs(old=>({...old,[stat]:e.target.value}))}/><button type="button" className="bb-button" onClick={()=>setModifier(stat)}>Stage</button></div>)}
       <p className={styles.note}>These adjustments use an independent administrator modifier source. They do not execute card effects.</p>
      </section>
     </>}
     {section==="Hide Matrix"&&<>
      <section className={styles.group}><h4 className={styles.groupTitle}>BakuCore placement · {view.placements.length} placed</h4>
       <p className={styles.note}>Select an occupied hex to inspect its core. Choose “Place selected” and then a destination hex to stage a move; occupied destinations swap positions.</p>
       <div className={styles.matrix} role="group" aria-label="Hide Matrix cells">{HEX_CELLS.map(hex=>{
        const placement=view.placements.find(p=>p.cell===hex.id);
        const index=placement?view.placements.indexOf(placement):-1;
        return <button type="button" key={hex.id} className={styles.hex} style={{left:(50+(hex.q+hex.r/2)*8.2)+"%",top:(50+hex.r*8.6)+"%"}} data-filled={!!placement||undefined} data-selected={placement?.core.id===selectedCore?.core.id||undefined} data-destination={placing||undefined} aria-label={hex.id+(placement?", "+placement.core.type+" core "+(index+1):", empty")+(placing?", move destination":"")} aria-pressed={placement?.core.id===selectedCore?.core.id} title={hex.id+(placement?" · "+placement.core.type:"")} onClick={()=>{if(placing&&selectedCore){if(hex.id!==selectedCore.cell)stage({type:"move-core",coreId:selectedCore.core.id,cell:hex.id});setPlacing(false);}else if(placement)setCoreId(placement.core.id);else setCell(hex.id);}}>{index>=0?index+1:""}</button>;
       })}</div>
       <div className={styles.actionRow}><button type="button" className="bb-button" disabled={!selectedCore} onClick={()=>setPlacing(value=>!value)}>{placing?"Cancel placement":"Place selected Core"}</button><span className={styles.note}>{placing?"Choose a destination hex above.":"Select a numbered hex to edit its Core."}</span></div>
       <div className={styles.coreList}>{view.placements.map((placement,i)=><button type="button" key={placement.core.id} className={styles.coreButton} aria-pressed={selectedCore?.core.id===placement.core.id} onClick={()=>{setCoreId(placement.core.id);setPlacing(false);}}>{i+1}. {placement.core.type}<small>{placement.cell} · {placement.attachedTo?"Attached":"On matrix"}</small></button>)}</div>
      </section>
      {selectedCore&&<section className={styles.group}><h4 className={styles.groupTitle}>Selected · {selectedCore.core.type}</h4>
       <div className={styles.fields}>
        <label className={styles.field}>Core printing<select value={coreReplacement} onChange={e=>setCoreReplacement(e.target.value)}><option value="">Choose printing…</option>{CORES.map(c=><option key={c.id} value={c.catalogId??c.id}>{c.type} · {c.bonus>=0?"+":""}{c.bonus} B / {c.damageBonus>=0?"+":""}{c.damageBonus} D</option>)}</select></label>
        <label className={styles.field}>Destination cell<select value={cell} onChange={e=>setCell(e.target.value)}>{HEX_CELLS.map(c=><option key={c.id} value={c.id}>{c.id}</option>)}</select></label>
        <label className={styles.field+" "+styles.full}>Attached to<select value={holder} onChange={e=>setHolder(e.target.value)}><option value="">Unattached · Hide Matrix</option>{allBakugan.map(b=><option key={b.id} value={b.id} disabled={!b.open}>{b.name} · {b.open?"Open":"Closed"}</option>)}</select></label>
       </div>
       <div className={styles.actionRow}>
        <button type="button" className="bb-button" disabled={!coreReplacement} onClick={()=>{
         const owner=view.players.findIndex(p=>p.cores.some(c=>c.id===selectedCore.core.id));
         if(owner<0){setMessage("Core owner could not be found.");return;}
         stage({type:"replace-core",seat:owner===0?"A":"B",slot:view.players[owner].cores.findIndex(c=>c.id===selectedCore.core.id),catalogId:coreReplacement});
        }}>Stage printing change</button>
        <button type="button" className="bb-button" disabled={!cell||cell===selectedCore.cell} onClick={()=>stage({type:"move-core",coreId:selectedCore.core.id,cell})}>Stage move / swap</button>
        <button type="button" className="bb-button" disabled={holder===(selectedCore.attachedTo??"")} onClick={()=>stage({type:"attach-core",coreId:selectedCore.core.id,bakuganId:holder||null})}>Stage attachment</button>
       </div>
      </section>}
     </>}
     {section==="Effects"&&<>
      <div className={styles.metrics}><div className={styles.metric}><span className={styles.metricValue}>{view.batch.length}</span><span className={styles.metricLabel}>Batch objects</span></div><div className={styles.metric}><span className={styles.metricValue}>{view.triggerOrders.length}</span><span className={styles.metricLabel}>Trigger orders</span></div><div className={styles.metric}><span className={styles.metricValue}>{view.pendingChoice?"Yes":"No"}</span><span className={styles.metricLabel}>Pending choice</span></div></div>
      <section className={styles.group}><h4 className={styles.groupTitle}>Resolution state</h4><div className={styles.fields}>
       <label className={styles.field}>Pending damage{number("match","pendingDamage",match.pendingDamage,0,100000)}</label>
       <label className={styles.field}>Pending loser<select value={view.pendingLoser??""} onChange={e=>stageSet("match","pendingLoser",e.target.value)}><option value="">None</option>{view.players.map((p,i)=><option value={p.id} key={p.id}>Player {i+1} · {p.name}</option>)}</select></label>
      </div>
      <p className={styles.note}>Resolution changes are test-only and may be rejected if they contradict the active game state.</p></section>
      {!!view.batch.length&&<section className={styles.group}><h4 className={styles.groupTitle}>Batch queue · resolve order</h4>
       {view.batch.map((effect,i)=><div className={styles.queueItem} key={effect.id}>
        <div><strong>{i+1}. {effect.card.displayName}</strong><small>Controller: {view.players.find(p=>p.id===effect.controllerId)?.name??"Unknown player"} · {effect.id}</small></div>
        <button type="button" className="bb-button" onClick={()=>stageSet("match","batch",view.batch.filter((_,index)=>index!==i))}>Stage removal</button>
       </div>)}
       <p className={styles.note}>Removing an unresolved Batch object is a diagnostic action. The preview checks remaining references and state validity.</p>
      </section>}
      {!!view.triggerOrders.length&&<section className={styles.group}><h4 className={styles.groupTitle}>Outstanding trigger orders</h4>
       {view.triggerOrders.map((request,i)=><div className={styles.queueItem} key={i}>
        <div><strong>{i+1}. {request.triggerIds.length} trigger(s)</strong><small>Controller: {view.players.find(p=>p.id===request.controllerId)?.name??"Unknown player"}</small></div>
        <button type="button" className="bb-button" onClick={()=>stageSet("match","triggerOrders",view.triggerOrders.filter((_,index)=>index!==i))}>Stage removal</button>
       </div>)}
      </section>}
      {view.pendingChoice&&<section className={styles.group}><h4 className={styles.groupTitle}>Pending choice</h4>
       <p className={styles.note}>{view.pendingChoice.schema.sourceName} · {Object.keys(view.pendingChoice.answers).length} player response(s) recorded. Edit the schema and answers in Advanced if required.</p>
      </section>}
      <section className={styles.group}><h4 className={styles.groupTitle}>Pending rules and decisions</h4>
       <div className={styles.fields}><div className={styles.field}>Batch queue<span className={styles.note}>{view.batch.length} object(s)</span><button type="button" className="bb-button" onClick={()=>{setScope("match");setField("batch");setSection("Advanced");}}>Inspect JSON…</button></div>
       <div className={styles.field}>Trigger orders<span className={styles.note}>{view.triggerOrders.length} request(s)</span><button type="button" className="bb-button" onClick={()=>{setScope("match");setField("triggerOrders");setSection("Advanced");}}>Inspect JSON…</button></div>
       <div className={styles.field}>Pending choice<span className={styles.note}>{view.pendingChoice?"A decision is outstanding":"No pending choice"}</span><button type="button" className="bb-button" onClick={()=>{setScope("match");setField("pendingChoice");setSection("Advanced");}}>Inspect JSON…</button></div>
       <div className={styles.field}>Rule modifiers<span className={styles.note}>Structured effect and replacement state</span><button type="button" className="bb-button" onClick={()=>{setScope("rules");setField("modifiers");setSection("Advanced");}}>Inspect JSON…</button></div>
       </div>
      </section>
     </>}
     {section==="Advanced"&&<>
      <section className={styles.group}><h4 className={styles.groupTitle}>Allow-listed field inspector</h4><p className={styles.note} style={{marginBottom:14}}>Use the original engine data shape. Preview validates the complete intervention; invalid JSON, prohibited fields and broken physical references are rejected.</p>
       <div className={styles.fields}>
        <label className={styles.field}>Scope<select value={scope} onChange={e=>{const next=e.target.value as Scope;setScope(next);setField((next==="match"?TEST_EDIT_MATCH_FIELDS:next==="player"?TEST_EDIT_PLAYER_FIELDS:next==="bakugan"?TEST_EDIT_BAKUGAN_FIELDS:TEST_EDIT_RULE_FIELDS)[0]);}}><option value="match">Match and decisions</option><option value="player">Player</option><option value="bakugan">Bakugan</option><option value="rules">Rules and effects</option></select></label>
        <label className={styles.field}>Field<select value={field} onChange={e=>setField(e.target.value)}>{fields.map(f=><option value={f} key={f}>{readable(f)}</option>)}</select></label>
        {(scope==="player"||scope==="bakugan")&&<label className={styles.field}>Player<select value={seat} onChange={e=>setSeat(e.target.value as Seat)}><option value="A">Player A</option><option value="B">Player B</option></select></label>}
        {scope==="bakugan"&&<label className={styles.field}>Bakugan<select value={slot} onChange={e=>setSlot(Number(e.target.value))}>{player.bakugan.map((b,i)=><option key={b.id} value={i}>{i+1}. {b.name}</option>)}</select></label>}
        <label className={styles.field+" "+styles.full}>JSON value<textarea value={json} onChange={e=>setJson(e.target.value)} spellCheck={false} rows={13} style={{fontFamily:"monospace",fontSize:12}}/></label>
       </div>
       <div className={styles.actionRow}><button type="button" className="bb-button" onClick={()=>{try{stageSet(scope,field,JSON.parse(json));}catch(cause){setMessage(cause instanceof Error?cause.message:"Invalid JSON.");}}}>Stage JSON edit</button></div>
      </section>
     </>}
    </main>
    {!quick&&<aside className={styles.review} aria-label="Staged intervention review">
     <header className={styles.reviewHeader}><h3>Change review</h3><p>{pending.length} / {TEST_EDIT_LIMIT} operations · {preview.error?"Invalid preview":"Atomic intervention"}</p></header>
     <div className={styles.reviewList} aria-live="polite">
      {pending.map((edit,i)=>{const detail=describe(edit,match);return <div key={i} className={styles.reviewItem}><div><strong>{i+1}. {detail.title}</strong><small>{detail.detail}</small></div><button type="button" className={styles.remove} aria-label={"Remove staged edit "+(i+1)} onClick={()=>{setPending(current=>current.filter((_,index)=>index!==i));setMessage("");}}><LucideIcon name="x" size={16}/></button></div>;})}
      {!pending.length&&<p className={styles.note} style={{padding:12}}>No changes staged. Adjust a control to preview the effect here.</p>}
     </div>
     <div className={styles.reviewBottom}><span className={styles.counter}>{pending.length} of 32 operations used</span><p className={styles.note}>Applying creates a new replay branch. Live and Training remain unchanged.</p></div>
    </aside>}
   </div>
   {(message||preview.error||error)&&<p role="alert" className={styles.error} style={{padding:"7px 16px",background:"var(--bb-page)"}}>{message||preview.error||error}</p>}
   {quick?<footer className={styles.footer}><span>Changes are recorded in the testing timeline.</span><button type="button" className="bb-button bb-button--primary" onClick={requestClose}>Done</button></footer>:<footer className={styles.footer}><label className={styles.footerLabel}>Intervention label <input aria-label="Intervention label" value={name} maxLength={80} onChange={e=>setName(e.target.value)}/></label><div className={styles.footerActions}><button type="button" className="bb-button" disabled={!pending.length||busy} onClick={()=>{setPending(old=>old.slice(0,-1));setMessage("");}}>Undo last</button><button type="button" className="bb-button" disabled={!pending.length||busy} onClick={()=>{setPending([]);setMessage("");}}>Clear</button><button type="button" className="bb-button bb-button--primary" disabled={!pending.length||busy||Boolean(preview.error)} onClick={()=>void apply()}>{busy?"Applying…":"Apply "+pending.length+" edit"+(pending.length===1?"":"s")}</button></div></footer>}
   {confirmation&&<div className={styles.confirmOverlay} data-confirm-action role="presentation">
    <div className={styles.confirmDialog} role="alertdialog" aria-modal="true" aria-labelledby="test-editor-confirm-title" aria-describedby="test-editor-confirm-description">
     <h3 id="test-editor-confirm-title" className={styles.groupTitle}>{confirmation==="discard"?"Discard staged edits?":"Clear this card zone?"}</h3>
     <p id="test-editor-confirm-description">{confirmation==="discard"
      ?"Discard "+pending.length+" unapplied change"+(pending.length===1?"":"s")+"? The current timeline and state will be preserved."
      :"Stage removal of all "+cards.length+" cards from "+zoneName(zone)+" for Player "+seat+"? Nothing changes until you apply the intervention."}</p>
     <div className={styles.actionRow}>
      <button type="button" className="bb-button" autoFocus onClick={()=>setConfirmation(null)}>Keep editing</button>
      <button type="button" className="bb-button bb-button--primary" onClick={acceptConfirmation}>{confirmation==="discard"?"Discard changes":"Stage clear zone"}</button>
     </div>
    </div>
   </div>}
   {picker&&<TestCardCataloguePicker mode={picker} zone={location(zone,slot)} bakugan={bakugan} maxSelections={Math.max(1,TEST_EDIT_LIMIT-pending.length)} onClose={()=>setPicker(null)} onSelect={async selection=>{
    const edits:TestEdit[]=selection.map(({card,quantity})=>picker==="add"
     ?{type:"add-card",seat,catalogId:card.catalogId,to:location(zone,slot),quantity}
     :picker==="replace"&&selected?{type:"replace-card",seat,cardId:selected.id,catalogId:card.catalogId}
     :{type:"replace-bakugan",seat,slot,catalogId:card.catalogId});
    if(await commitCards(edits,picker==="add"?"Add cards from catalogue":"Replace card"))setPicker(null);
   }}/>}
  </aside>
 </div>;
}
