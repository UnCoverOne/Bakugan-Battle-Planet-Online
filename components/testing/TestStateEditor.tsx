"use client";
import {useEffect,useState} from "react";
import {CORES} from "../../lib/data";
import {TestCardCataloguePicker} from "./TestCardCataloguePicker";
import {HEX_CELLS,type MatchState} from "../../lib/game";
import {TEST_EDIT_BAKUGAN_FIELDS,TEST_EDIT_MATCH_FIELDS,TEST_EDIT_PLAYER_FIELDS,TEST_EDIT_RULE_FIELDS,TEST_PHASES,type TestEdit,type TestIntervention} from "../../lib/testing/intervention";
import {ZONES,ZONE_LABELS,type Seat,type ScenarioZone} from "../../lib/testing/scenario";
import {LucideIcon} from "../design-system/LucideIcon";
import styles from "./TestExecution.module.css";

type Section="Match"|"Players"|"Cards"|"Bakugan"|"BakuCores"|"Advanced";
const sections:Section[]=["Match","Players","Cards","Bakugan","BakuCores","Advanced"];
const label=(s:string)=>s.replace(/([a-z])([A-Z])/g,"$1 $2").replace(/([a-z])([0-9])/g,"$1 $2");
const zones=(match:MatchState,seat:Seat)=>{
 const p=match.players[seat==="A"?0:1];
 return {hand:p.hand,deck:p.deckCards,discard:p.discard,energy:p.energyZone,heroes:p.heroes};
};
export function TestStateEditor({match,cursor,busy,error,onClose,onApply,initialTarget}:{
 match:MatchState;cursor:number;busy:boolean;error:string;onClose:()=>void;onApply:(edit:TestIntervention)=>Promise<boolean>;
 initialTarget?:{seat:Seat;zone?:ScenarioZone|"evo"|"gear";cardId?:string;bakuganSlot?:number;coreId?:string;picker?:"add"|"replace"|"character"}|null;
}){
 const [section,setSection]=useState<Section>(initialTarget?.zone||initialTarget?.cardId?"Cards":initialTarget?.bakuganSlot!==undefined?"Bakugan":initialTarget?.coreId?"BakuCores":"Match");
 const [seat,setSeat]=useState<Seat>(initialTarget?.seat??"A"),[slot,setSlot]=useState(initialTarget?.bakuganSlot??0);
 const [pending,setPending]=useState<TestEdit[]>([]);
 const [name,setName]=useState("Administrator adjustment");
 const [zone,setZone]=useState<ScenarioZone|"evo"|"gear">(initialTarget?.zone??"hand"),[cardId,setCardId]=useState(initialTarget?.cardId??"");
 const [destination,setDestination]=useState<ScenarioZone|"evo"|"gear">("hand"),[destinationIndex,setDestinationIndex]=useState("");
 const [picker,setPicker]=useState<"add"|"replace"|"character"|null>(initialTarget?.picker??null);
 const [quantity,setQuantity]=useState(1);
 const [coreId,setCoreId]=useState(initialTarget?.coreId??match.placements[0]?.core.id??"");
 const [cell,setCell]=useState(match.placements[0]?.cell??"");
 const [holder,setHolder]=useState("");
 const [coreReplacement,setCoreReplacement]=useState("");

 const [scope,setScope]=useState<"match"|"player"|"bakugan"|"rules">("match");
 const [field,setField]=useState<string>("pendingDamage");
 const [json,setJson]=useState("0");
 const [message,setMessage]=useState("");
 const [modifierInputs,setModifierInputs]=useState<Record<string,string>>({});
 const p=match.players[seat==="A"?0:1],bakugan=p.bakugan[slot];
 const owned=zones(match,seat);
 const cards=zone==="evo"?bakugan.evoStack:zone==="gear"?bakugan.bakuGear??[]:owned[zone];

 const selected=cards.find(card=>card.id===cardId)??cards[0];
 const selectedCore=match.placements.find(c=>c.core.id===coreId)??match.placements[0];
 const allBakugan=match.players.flatMap(player=>player.bakugan);
 const fields=scope==="match"?TEST_EDIT_MATCH_FIELDS:scope==="player"?TEST_EDIT_PLAYER_FIELDS:scope==="bakugan"?TEST_EDIT_BAKUGAN_FIELDS:TEST_EDIT_RULE_FIELDS;
 const currentField=(fieldName:string,whichScope=scope):unknown=>{
  const target=whichScope==="match"?match:whichScope==="rules"?match.rules:whichScope==="player"?p:bakugan;
  return (target as unknown as Record<string,unknown>|undefined)?.[fieldName]??null;
 };
 function stagedValue<T>(scope:"match"|"player"|"bakugan"|"rules",field:string,base:T,targetSeat=seat,targetSlot=slot):T{
  for(let i=pending.length-1;i>=0;i--){
   const edit=pending[i];
   if(edit.type==="set"&&edit.scope===scope&&edit.field===field
    &&(scope==="match"||scope==="rules"||edit.seat===targetSeat)
    &&(scope!=="bakugan"||edit.slot===targetSlot))return edit.value as T;
  }
  return base;
 }
 const stage=(edit:TestEdit)=>{
  if(pending.length>=32){setMessage("Apply or clear the current 32 edits before staging more.");return;}
  setPending(current=>[...current,edit]);setMessage("");
 };
 const stageSet=(scope:"match"|"player"|"bakugan"|"rules",field:string,value:unknown)=>stage({type:"set",scope,field,value,...(scope==="player"||scope==="bakugan"?{seat}:{}),...(scope==="bakugan"?{slot}:{})});
 useEffect(()=>{setJson(JSON.stringify(currentField(fields.includes(field as never)?field:fields[0]),null,2)??"null");},[scope,field,seat,slot,match]); // eslint-disable-line react-hooks/exhaustive-deps

 useEffect(()=>{setCell(selectedCore?.cell??"");setCoreReplacement("");setHolder(selectedCore?.attachedTo??"");},[coreId,match]); // eslint-disable-line react-hooks/exhaustive-deps
 const apply=async()=>{
  if(!pending.length||busy)return;
  try{
   const success=await onApply({label:name.trim()||"Administrator adjustment",edits:pending});
   if(success){setPending([]);setMessage("Intervention applied and recorded as a new timeline branch.");onClose();}
  }catch(cause){setMessage(cause instanceof Error?cause.message:"Intervention rejected.");}
 };
 const number=(field:string,value:number,min:number,max:number,scope:"match"|"player"|"bakugan")=>{
  const displayed=stagedValue(scope,field,value);
  return <input aria-label={label(field)} type="number" min={min} max={max} defaultValue={displayed} key={field+seat+slot+":"+cursor+":"+displayed} onBlur={e=>{
   const n=e.currentTarget.valueAsNumber;
   if(Number.isSafeInteger(n)&&n>=min&&n<=max&&n!==displayed)stageSet(scope,field,n);
   else e.currentTarget.value=String(displayed);
  }}/>;
 };
 const bool=(field:string,value:boolean,scope:"player"|"bakugan")=><input aria-label={label(field)} type="checkbox" checked={stagedValue(scope,field,value)} onChange={e=>stageSet(scope,field,e.target.checked)}/>;
 return <aside className={styles.panel} aria-label="Edit current test state">
  <header><h2>Edit current state</h2><button type="button" className={styles.icon} aria-label="Close state editor" onClick={onClose}><LucideIcon name="x"/></button></header>
  <div className={styles.muted}>Paused at step {cursor} · Stage changes, review them, then apply atomically. The current branch and all checkpoints are preserved. Editing never affects Live or Training.</div>
  <nav className={styles.seats} aria-label="State editor sections" style={{flexWrap:"wrap"}}>
    {sections.map(s=><button type="button" key={s} aria-pressed={section===s} onClick={()=>{setSection(s);setMessage("");}}>{s}</button>)}
  </nav>
  <div className={styles.body}>
   {section==="Match"&&<>
    <label>Turn {number("turn",match.turn,0,100000,"match")}</label>
    <label>Phase<select aria-label="Game phase" value={stagedValue("match","phase",match.phase)} onChange={e=>stageSet("match","phase",e.target.value)}>{TEST_PHASES.map(phase=><option key={phase} value={phase}>{label(phase)}</option>)}</select></label>
    <label>Priority<select aria-label="Priority player" value={stagedValue("match","priority",match.priority)} onChange={e=>stageSet("match","priority",e.target.value)}>{match.players.map((p,i)=><option key={p.id} value={p.id}>Player {i+1} · {p.name}</option>)}</select></label>
    <label>Starting player<select aria-label="Starting player" value={stagedValue("match","startingPlayer",match.startingPlayer)} onChange={e=>stageSet("match","startingPlayer",e.target.value)}>{match.players.map((p,i)=><option key={p.id} value={p.id}>Player {i+1} · {p.name}</option>)}</select></label>
    <label>Pending damage {number("pendingDamage",match.pendingDamage,0,100000,"match")}</label>
    <p className={styles.muted}>Complex phases, pending choices, and damage-resolution details are editable under Advanced.</p>
   </>}
   {section!=="Match"&&section!=="Advanced"&&<label>Player<select aria-label="Edit player" value={seat} onChange={e=>{setSeat(e.target.value as Seat);setSlot(0);}}><option value="A">Player A</option><option value="B">Player B</option></select></label>}
   {section==="Players"&&<>
    <label>Floating Energy {number("energy",p.energy,0,1000,"player")}</label>
    <label className={styles.row}>Energized this turn {bool("energizedThisTurn",p.energizedThisTurn,"player")}</label>
    <label>Selected Bakugan<select aria-label="Selected Bakugan" value={stagedValue("match","selected",match.selected)[p.id]??""} onChange={e=>stageSet("match","selected",{...stagedValue("match","selected",match.selected),[p.id]:e.target.value})}><option value="">None</option>{p.bakugan.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
    <p className={styles.muted}>Deck order and energy-card orientation are editable under Cards and Advanced.</p>
   </>}
   {section==="Cards"&&<>
    <div className={styles.seats} style={{flexWrap:"wrap"}}>{ZONES.map(z=><button type="button" key={z} aria-pressed={zone===z} onClick={()=>setZone(z)}>{ZONE_LABELS[z]} ({owned[z].length})</button>)}{(["evo","gear"] as const).map(z=><button type="button" key={z} aria-pressed={zone===z} onClick={()=>setZone(z)}>{z==="evo"?"Evolutions":"Baku-Gear"} ({z==="evo"?bakugan.evoStack.length:bakugan.bakuGear?.length??0})</button>)}</div>
    {(zone==="evo"||zone==="gear"||destination==="evo"||destination==="gear")&&<label>Attachment Bakugan<select aria-label="Attachment Bakugan" value={slot} onChange={e=>setSlot(Number(e.target.value))}>{p.bakugan.map((b,i)=><option key={b.id} value={i}>{i+1}. {b.name}</option>)}</select></label>}
    <label>Physical card<select aria-label="Physical card" value={selected?.id??""} onChange={e=>setCardId(e.target.value)}>{cards.map((c,i)=><option key={c.id} value={c.id}>{i+1}. {c.displayName} · {c.id}</option>)}</select></label>
    {selected&&<>
     {zone==="energy"&&<label className={styles.row}>Uncharged Energy card<input aria-label="Uncharged Energy card" type="checkbox" checked={stagedValue("player","unchargedEnergyIds",p.unchargedEnergyIds??[]).includes(selected.id)} onChange={e=>{
       const old=stagedValue("player","unchargedEnergyIds",p.unchargedEnergyIds??[]);
       stageSet("player","unchargedEnergyIds",e.target.checked?[...new Set([...old,selected.id])]:old.filter(id=>id!==selected.id));
      }}/></label>}
     <label>Destination<select aria-label="Card destination" value={destination} onChange={e=>setDestination(e.target.value as ScenarioZone|"evo"|"gear")}>{ZONES.map(z=><option key={z} value={z}>{ZONE_LABELS[z]}</option>)}<option value="evo">Evolution (selected Bakugan)</option><option value="gear">Baku-Gear (selected Bakugan)</option></select></label>
     <label>Insert at index (0 = top/front)<input type="number" min={0} max={100} placeholder="End of zone" value={destinationIndex} onChange={e=>setDestinationIndex(e.target.value)}/></label>
     <button type="button" className="bb-button" onClick={()=>stage({type:"move-card",seat,cardId:selected.id,to:destination==="evo"||destination==="gear"?{zone:destination,slot}:{zone:destination},...(destinationIndex.trim()?{index:Number(destinationIndex)}:{})})}>Stage move / reorder</button>
     <div className={styles.row}><button type="button" className="bb-button" onClick={()=>setPicker("replace")}>Browse replacement cards…</button><button type="button" className="bb-button" onClick={()=>stage({type:"duplicate-card",seat,cardId:selected.id})}>Stage duplicate</button><button type="button" className="bb-button" onClick={()=>stage({type:"remove-card",seat,cardId:selected.id})}>Stage removal</button></div>
    </>}
    <div className={styles.row}><button type="button" className="bb-button bb-button--primary" onClick={()=>setPicker("add")}>Browse catalogue to add cards…</button><button type="button" className="bb-button" disabled={!cards.length} onClick={()=>stage({type:"clear-zone",seat,zone:zone==="evo"||zone==="gear"?{zone,slot}:{zone}})}>Stage clear zone</button></div>
    <label>Number of cards to add<input aria-label="Cards per selection" type="number" min={1} max={32} value={quantity} onChange={e=>setQuantity(Math.max(1,Math.min(32,Number(e.target.value)||1)))}/></label>
    <p className={styles.muted}>Card changes are administrator-only testing interventions, recorded in the timeline without activating card effects.</p>
   </>}
   {section==="Bakugan"&&<>
    <label>Bakugan<select aria-label="Bakugan slot" value={slot} onChange={e=>setSlot(Number(e.target.value))}>{p.bakugan.map((b,i)=><option key={b.id} value={i}>{i+1}. {b.name}</option>)}</select></label>
    <button className="bb-button" type="button" onClick={()=>setPicker("character")}>Browse Character cards to replace…</button>
    <label className={styles.row}>Open {bool("open",bakugan.open,"bakugan")}</label>
    <label className={styles.row}>Fused {bool("fused",Boolean(bakugan.fused),"bakugan")}</label>
    <label>Roll accuracy % {number("rollAccuracy",bakugan.rollAccuracy,0,100,"bakugan")}</label>
    <label>Double Core chance % {number("doubleCoreChance",bakugan.doubleCoreChance,0,100,"bakugan")}</label>
    {(["power","damage","FrostStrike","DoubleStrike","ShadowStrike"] as const).map(stat=><div key={stat} className={styles.row}><label>{label(stat)}</label><input aria-label={stat+" modifier"} type="number" min={-10000} max={10000} value={modifierInputs[stat]??"0"} onChange={e=>setModifierInputs(old=>({...old,[stat]:e.target.value}))} style={{width:86}}/><button className="bb-button" type="button" onClick={()=>{
     const value=Number(modifierInputs[stat]??"0");
     if(Number.isSafeInteger(value)&&value>=-10000&&value<=10000)stage({type:"adjust",bakuganId:bakugan.id,stat,amount:value});
     else setMessage("Enter an integer modifier between -10000 and 10000.");
    }}>Stage</button></div>)}
    <p className={styles.muted}>Modifiers have an independent Administrator source, leaving ordinary card effects intact.</p>
   </>}
   {section==="BakuCores"&&<>
    <label>BakuCore<select aria-label="Edit BakuCore" value={selectedCore?.core.id??""} onChange={e=>setCoreId(e.target.value)}>{match.placements.map(c=><option key={c.core.id} value={c.core.id}>{c.core.type} · {c.core.id}</option>)}</select></label>
    {selectedCore&&<>
     <label>Printing<select aria-label="Core printing" value={coreReplacement} onChange={e=>setCoreReplacement(e.target.value)}><option value="">Select printing</option>{CORES.map(c=><option key={c.id} value={c.catalogId??c.id}>{c.type} {c.bonus}B / {c.damageBonus}D</option>)}</select></label>
     <button className="bb-button" type="button" disabled={!coreReplacement} onClick={()=>{const owner=match.players.findIndex(player=>player.cores.some(c=>c.id===selectedCore.core.id));stage({type:"replace-core",seat:owner===0?"A":"B",slot:match.players[owner].cores.findIndex(c=>c.id===selectedCore.core.id),catalogId:coreReplacement});}}>Stage printing change</button>
     <label>Cell<select aria-label="Core cell" value={cell} onChange={e=>setCell(e.target.value)}>{HEX_CELLS.map(c=><option key={c.id} value={c.id}>{c.id}</option>)}</select></label>
     <button className="bb-button" type="button" disabled={cell===selectedCore.cell} onClick={()=>stage({type:"move-core",coreId:selectedCore.core.id,cell})}>Stage cell move / swap</button>
     <label>Holder<select aria-label="Core holder" value={holder} onChange={e=>setHolder(e.target.value)}><option value="">Unattached (Hide Matrix)</option>{allBakugan.map(b=><option key={b.id} value={b.id} disabled={!b.open}>{b.name} · {b.id}</option>)}</select></label>
     <button className="bb-button" type="button" onClick={()=>stage({type:"attach-core",coreId:selectedCore.core.id,bakuganId:holder||null})}>Stage attachment</button>
    </>}
   </>}
   {section==="Advanced"&&<>
    <p className={styles.muted}>Advanced: change complex testing-only fields, such as a Batch stack, trigger orders, pending choices, effect state, reroll data, turn metadata or rules modifiers. Use the actual IDs shown in the snapshot; structurally invalid edits are rejected.</p>
    <label>Scope<select aria-label="Advanced edit scope" value={scope} onChange={e=>{const next=e.target.value as typeof scope;setScope(next);setField((next==="match"?TEST_EDIT_MATCH_FIELDS:next==="player"?TEST_EDIT_PLAYER_FIELDS:next==="bakugan"?TEST_EDIT_BAKUGAN_FIELDS:TEST_EDIT_RULE_FIELDS)[0]);}}><option value="match">Match and pending decisions</option><option value="player">Player</option><option value="bakugan">Bakugan</option><option value="rules">Rules and effects</option></select></label>
    {(scope==="player"||scope==="bakugan")&&<label>Player<select aria-label="Advanced player" value={seat} onChange={e=>setSeat(e.target.value as Seat)}><option value="A">Player A</option><option value="B">Player B</option></select></label>}
    {scope==="bakugan"&&<label>Bakugan<select aria-label="Advanced Bakugan" value={slot} onChange={e=>setSlot(Number(e.target.value))}>{p.bakugan.map((b,i)=><option key={b.id} value={i}>{b.name}</option>)}</select></label>}
    <label>Field<select aria-label="Advanced field" value={field} onChange={e=>setField(e.target.value)}>{fields.map(f=><option key={f} value={f}>{label(f)}</option>)}</select></label>
    <label>JSON value<textarea aria-label="Field JSON value" rows={10} value={json} onChange={e=>setJson(e.target.value)} spellCheck={false} style={{width:"100%",fontFamily:"monospace",fontSize:12,background:"var(--bb-page)",color:"var(--bb-text)",border:"1px solid var(--bb-border)",padding:8,boxSizing:"border-box"}}/></label>
    <button className="bb-button" type="button" onClick={()=>{try{stageSet(scope,field,JSON.parse(json));}catch(cause){setMessage(cause instanceof Error?cause.message:"Invalid JSON.");}}}>Stage JSON edit</button>
   </>}
  </div>
  {picker&&<TestCardCataloguePicker mode={picker} zone={zone==="evo"||zone==="gear"?{zone,slot}:{zone}} bakugan={bakugan} onClose={()=>setPicker(null)} onSelect={card=>{
    if(picker==="add")stage({type:"add-card",seat,catalogId:card.catalogId,to:zone==="evo"||zone==="gear"?{zone,slot}:{zone},quantity});
    else if(picker==="replace"&&selected)stage({type:"replace-card",seat,cardId:selected.id,catalogId:card.catalogId});
    else if(picker==="character")stage({type:"replace-bakugan",seat,slot,catalogId:card.catalogId});
    setPicker(null);
  }}/>} 
  <div className={styles.timelineToolbar} style={{display:"grid",gap:6}}>
   <label>Intervention label<input aria-label="Intervention label" value={name} maxLength={80} onChange={e=>setName(e.target.value)}/></label>
   <strong>Staged edits ({pending.length} / 32)</strong>
   <div style={{maxHeight:125,overflow:"auto"}}>
    {pending.map((e,i)=><div key={i} className={styles.row} style={{borderBottom:"1px solid var(--bb-border)"}}><small style={{flex:1,overflowWrap:"anywhere"}}>{i+1}. {e.type}{e.type==="set"?" · "+e.scope+"."+e.field+" = "+(JSON.stringify(e.value)??"undefined").slice(0,100):e.type==="adjust"?" · "+e.stat+" = "+e.amount:""}</small><button type="button" className={styles.icon} aria-label={"Remove staged edit "+(i+1)} onClick={()=>setPending(old=>old.filter((_,j)=>j!==i))}><LucideIcon name="x" size={15}/></button></div>)}
    {!pending.length&&<p className={styles.muted}>No edits staged.</p>}
   </div>
   {(message||error)&&<p role="alert" className={styles.error}>{message||error}</p>}
   <div className={styles.row}><button type="button" className="bb-button" disabled={!pending.length||busy} onClick={()=>{setPending([]);setMessage("");}}>Clear</button><button type="button" className="bb-button bb-button--primary" disabled={!pending.length||busy||pending.length>32} onClick={()=>void apply()}>{busy?"Applying…":"Apply "+pending.length+(pending.length===1?" edit":" edits")}</button></div>
  </div>
 </aside>;
}
