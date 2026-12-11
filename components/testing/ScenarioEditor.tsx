"use client";
import {useEffect,useMemo,useRef,useState,type ReactNode} from "react";
import {BAKUGAN,CARDS,CARD_BY_ID,CORES} from "../../lib/data";
import {HEX_CELLS} from "../../lib/game";
import {PHASE_LABELS,SCENARIO_PHASES,SEATS,ZONES,ZONE_LABELS,scenarioCardCount,type Seat,type ScenarioConfig,type ScenarioPlayer,type ScenarioZone,type ScenarioBakugan} from "../../lib/testing/scenario";
import {changeScenarioPhase,moveScenarioCard} from "../../lib/testing/scenario-model";
import {LucideIcon} from "../design-system/LucideIcon";
import {ResponsiveCardImage} from "../game-screen-v2/ResponsiveCardImage";
import styles from "./ScenarioEditor.module.css";

type Section="Match"|"Players"|"Card zones"|"Bakugan"|"Hide Matrix"|"Effects & Batch"|"Randomness";
const sections:Section[]=["Match","Players","Card zones","Bakugan","Hide Matrix","Effects & Batch","Randomness"];
const cardName=(id:string)=>CARD_BY_ID.get(id)?.displayName??id;
const coreName=(id:string)=>{const c=CORES.find(c=>(c.catalogId??c.id)===id);return c?c.type+" "+(c.bonus>=0?"+":"")+c.bonus+" B / "+(c.damageBonus>=0?"+":"")+c.damageBonus+" D · "+id:id;};
function Row({label,children}:{label:string;children:ReactNode}){return <div className={styles.property}><span>{label}</span><div>{children}</div></div>;}
function NumberField({label,value,min,max,onChange}:{label:string;value:number;min:number;max:number;onChange:(n:number)=>void}){
 return <input aria-label={label} type="number" min={min} max={max} step={1} value={value} onChange={e=>{const n=e.currentTarget.valueAsNumber;if(Number.isFinite(n))onChange(n);}}/>;
}
function Check({label,checked,onChange}:{label:string;checked:boolean;onChange:(v:boolean)=>void}){return <input aria-label={label} type="checkbox" checked={checked} onChange={e=>onChange(e.target.checked)}/>;}
function SeatSelect({label,value,onChange}:{label:string;value:Seat;onChange:(s:Seat)=>void}){return <select aria-label={label} value={value} onChange={e=>onChange(e.target.value as Seat)}><option value="A">Player A</option><option value="B">Player B</option></select>;}
function CardPicker({value,onChange,filter,label="Choose card"}:{value:string;onChange:(id:string)=>void;filter?:(id:string)=>boolean;label?:string}){
 const [query,setQuery]=useState("");
 const choices=useMemo(()=>CARDS.filter(c=>c.type!=="Character"&&(!filter||filter(c.catalogId))&&(!query||[c.displayName,c.name,c.catalogId,c.type,c.faction].join(" ").toLowerCase().includes(query.toLowerCase()))).slice(0,100),[query,filter]);
 return <div className={styles.picker}><input type="search" aria-label="Search catalogue" placeholder="Search catalogue" value={query} onChange={e=>setQuery(e.target.value)}/>
 <select aria-label={label} value={value} onChange={e=>onChange(e.target.value)}><option value="">Select card</option>{value&&!choices.some(c=>c.catalogId===value)&&<option value={value}>{cardName(value)} · {value}</option>}{choices.map(c=><option key={c.catalogId} value={c.catalogId}>{c.displayName} · {c.catalogId}</option>)}</select></div>;
}
export function ScenarioEditor({value,seed,busy,dirty,error,onChange,onSeed,onApply,onRevert,onClose}:{value:ScenarioConfig;seed:string;busy:boolean;dirty:boolean;error:string;onChange:(v:ScenarioConfig)=>void;onSeed:(s:string)=>void;onApply:()=>void;onRevert:()=>void;onClose:()=>void}){
 const [section,setSection]=useState<Section>("Match"),[seat,setSeat]=useState<Seat>("A"),[zone,setZone]=useState<ScenarioZone>("hand"),[index,setIndex]=useState(0),[slot,setSlot]=useState(0),[moveTo,setMoveTo]=useState<ScenarioZone>("deck"),[replacement,setReplacement]=useState(""),[attachFrom,setAttachFrom]=useState(""),[batchSeat,setBatchSeat]=useState<Seat>("A"),[batchIndex,setBatchIndex]=useState(""),[localError,setLocalError]=useState(""),[coreIndex,setCoreIndex]=useState(0);
 const first=useRef<HTMLButtonElement>(null);
 useEffect(()=>{first.current?.focus();},[]);
 const p=value.players[seat],b=p.bakugan[slot],cards=p.zones[zone],selected=Math.min(index,Math.max(0,cards.length-1)),card=cards[selected]?CARD_BY_ID.get(cards[selected]):undefined;
 function change(fn:(next:ScenarioConfig)=>void){const next=structuredClone(value);fn(next);onChange(next);setLocalError("");}
 function player(fn:(next:ScenarioPlayer)=>void,clearBatch=false){change(next=>{fn(next.players[seat]);if(clearBatch&&next.batch.length){next.batch=[];}});if(clearBatch&&value.batch.length)setLocalError("Batch queue cleared after changing card assignments.");}
 function bakugan(fn:(next:ScenarioBakugan)=>void){player(next=>fn(next.bakugan[slot]));}
 function move(target:ScenarioZone,toIndex?:number){
  try{const next=structuredClone(value);next.players[seat]=moveScenarioCard(p,zone,selected,target,toIndex);next.batch=[];onChange(next);setIndex(toIndex===undefined?Math.max(0,selected-1):toIndex);setLocalError(value.batch.length?"Batch queue cleared after changing card order.":"");}catch(cause){setLocalError(String(cause));}
 }
 function changeSection(s:Section){setSection(s);setLocalError("");setReplacement("");setAttachFrom("");}
 const sharedSeat=<SeatSelect label="Configure player" value={seat} onChange={s=>{setSeat(s);setIndex(0);setSlot(0);setReplacement("");setAttachFrom("");}}/>;
 const attachmentChoices=ZONES.flatMap(z=>p.zones[z].flatMap((id,i)=>CARD_BY_ID.get(id)?.type==="Evo"||CARD_BY_ID.get(id)?.type==="Baku-Gear"?[{zone:z,index:i,id}]:[]));
 const priorityWindow=["preRoll","power","endPlay"].includes(value.phase);
 return <aside className={styles.editor} aria-label="Scenario setup">
  <header className={styles.header}><h2>Setup</h2><button ref={first} type="button" className={styles.icon} aria-label="Close setup" onClick={onClose}><LucideIcon name="x"/></button></header>
  <nav className={styles.tabs} aria-label="Setup sections">{sections.map(s=><button type="button" key={s} aria-current={section===s?"page":undefined} onClick={()=>changeSection(s)}>{s}</button>)}</nav>
  <fieldset className={styles.body} disabled={busy}>
   {section==="Match"&&<>
    <Row label="Name"><input aria-label="Scenario name" value={value.name} maxLength={80} onChange={e=>change(n=>{n.name=e.target.value;})}/></Row>
    <Row label="Format"><select aria-label="Match format" value={value.format} onChange={e=>change(n=>{n.format=e.target.value as ScenarioConfig["format"];})}><option value="bo1">Best of 1</option><option value="bo3">Best of 3</option></select></Row>
    <Row label="Turn"><NumberField label="Turn" min={1} max={100} value={value.turn} onChange={v=>change(n=>{n.turn=v;})}/></Row>
    <Row label="Phase"><select aria-label="Phase" value={value.phase} onChange={e=>{onChange(changeScenarioPhase(value,e.target.value as ScenarioConfig["phase"]));setLocalError(value.batch.length?"Batch queue cleared after changing phase.":"");}}>{SCENARIO_PHASES.map(phase=><option key={phase} value={phase}>{PHASE_LABELS[phase]}</option>)}</select></Row>
    <Row label="Starting player"><SeatSelect label="Starting player" value={value.starting} onChange={s=>change(n=>{n.starting=s;})}/></Row>
    <Row label="Priority"><SeatSelect label="Priority" value={value.priority} onChange={s=>change(n=>{n.priority=s;})}/></Row>
   </>}
   {section==="Players"&&<>
    <Row label="Player">{sharedSeat}</Row>
    <Row label="Name"><input aria-label="Player name" value={p.name} maxLength={40} onChange={e=>player(n=>{n.name=e.target.value;})}/></Row>
    <Row label="Floating Energy"><NumberField label="Floating Energy" min={0} max={100} value={p.energy} onChange={v=>player(n=>{n.energy=v;})}/></Row>
    <Row label="Energized"><Check label="Energized this turn" checked={p.energized} onChange={v=>player(n=>{n.energized=v;})}/></Row>
    <Row label="Selected Bakugan"><select aria-label="Selected Bakugan" value={p.selected??""} onChange={e=>player(n=>{n.selected=e.target.value===""?null:Number(e.target.value);})}><option value="">None</option>{p.bakugan.map((b,i)=><option key={i} value={i}>{cardName(b.character)}</option>)}</select></Row>
    <Row label="Main Deck cards"><output>{scenarioCardCount(p)} / 40</output></Row>
   </>}
   {section==="Card zones"&&<>
    <Row label="Player">{sharedSeat}</Row>
    <div className={styles.zones} aria-label="Card zones">{ZONES.map(z=><button type="button" key={z} aria-current={zone===z?"page":undefined} onClick={()=>{setZone(z);setIndex(0);setReplacement("");}}>{ZONE_LABELS[z]} <small>{p.zones[z].length}</small></button>)}</div>
    {cards.length?<div className={styles.cards} role="group" aria-label={ZONE_LABELS[zone]+" cards"}>{cards.map((id,i)=><button type="button" key={i} aria-label={cardName(id)+", card "+(i+1)} aria-pressed={i===selected} onClick={()=>{setIndex(i);setReplacement("");}}><ResponsiveCardImage src={CARD_BY_ID.get(id)?.art??""} alt="" cardType={CARD_BY_ID.get(id)?.type}/><small>{i+1}</small></button>)}</div>:<p className={styles.empty}>Empty zone</p>}
    {card&&<>
     <strong className={styles.cardTitle}>{card.displayName}</strong>
     <div className={styles.actions}><button type="button" className={styles.icon} aria-label="Move card earlier" disabled={!selected} onClick={()=>move(zone,selected-1)}><LucideIcon name="arrow-left"/></button><button type="button" className={styles.icon} aria-label="Move card later" disabled={selected===cards.length-1} onClick={()=>move(zone,selected+1)}><LucideIcon name="arrow-right"/></button><select aria-label="Destination zone" value={moveTo} onChange={e=>setMoveTo(e.target.value as ScenarioZone)}>{ZONES.map(z=><option key={z} value={z}>{ZONE_LABELS[z]}</option>)}</select><button type="button" className="bb-button" disabled={zone===moveTo} onClick={()=>move(moveTo)}>Move</button></div>
     {zone==="energy"&&<Row label="Uncharged"><Check label="Uncharged Energy card" checked={p.uncharged.includes(selected)} onChange={v=>player(n=>{n.uncharged=v?[...n.uncharged,selected].sort((a,b)=>a-b):n.uncharged.filter(i=>i!==selected);})}/></Row>}
     <CardPicker value={replacement} onChange={setReplacement} filter={id=>zone!=="heroes"||["Hero","Flip Hero"].includes(CARD_BY_ID.get(id)?.type??"")} label="Replacement card"/>
     <button type="button" className="bb-button" disabled={!replacement} onClick={()=>{player(n=>{n.zones[zone][selected]=replacement;},true);setReplacement("");}}>Replace card</button>
    </>}
   </>}
   {section==="Bakugan"&&<>
    <Row label="Player">{sharedSeat}</Row>
    <div className={styles.zones}>{p.bakugan.map((item,i)=><button type="button" key={i} aria-current={i===slot?"page":undefined} onClick={()=>{setSlot(i);setAttachFrom("");}}>{i+1}</button>)}</div>
    <Row label="Character"><select aria-label="Character" value={b.character} onChange={e=>{const base=BAKUGAN.find(x=>x.character.catalogId===e.target.value)!;bakugan(n=>{n.character=base.character.catalogId;n.accuracy=base.rollAccuracy;n.doubleCore=base.doubleCoreChance;});}}>{BAKUGAN.map(item=><option key={item.id} value={item.character.catalogId}>{item.name} · {item.faction} · {item.character.catalogId}</option>)}</select></Row>
    <Row label="Open"><Check label="Open Bakugan" checked={b.open} onChange={v=>change(n=>{n.players[seat].bakugan[slot].open=v;if(!v)for(const core of n.placements)if(core.holder?.seat===seat&&core.holder.slot===slot)core.holder=null;})}/></Row>
    <Row label="Roll accuracy %"><NumberField label="Roll accuracy" min={0} max={100} value={b.accuracy} onChange={v=>bakugan(n=>{n.accuracy=v;})}/></Row>
    <Row label="Double Core %"><NumberField label="Double Core chance" min={0} max={100} value={b.doubleCore} onChange={v=>bakugan(n=>{n.doubleCore=v;})}/></Row>
    {(["evo","gear"] as const).map(kind=><div key={kind} className={styles.group}><h3>{kind==="evo"?"Evolutions":"Baku-Gear"}</h3>{b[kind].map((id,i)=><div className={styles.line} key={i}><span>{cardName(id)}</span><button type="button" className={styles.icon} aria-label={"Return "+cardName(id)+" to deck"} onClick={()=>player(n=>{const [id]=n.bakugan[slot][kind].splice(i,1);n.zones.deck.push(id);},true)}><LucideIcon name="undo-2"/></button></div>)}</div>)}
    <select aria-label="Attachment from card zone" value={attachFrom} onChange={e=>setAttachFrom(e.target.value)}><option value="">Select Evo or Gear from zones</option>{attachmentChoices.map(a=><option key={a.zone+":"+a.index} value={a.zone+":"+a.index}>{cardName(a.id)} · {ZONE_LABELS[a.zone]} {a.index+1}</option>)}</select>
    <button type="button" className="bb-button" disabled={!attachFrom} onClick={()=>{const [z,i]=attachFrom.split(":") as [ScenarioZone,string];const at=Number(i),id=p.zones[z][at],kind=CARD_BY_ID.get(id)?.type==="Evo"?"evo":"gear";if(!id)return;player(n=>{n.zones[z].splice(at,1);if(z==="energy")n.uncharged=n.uncharged.filter(x=>x!==at).map(x=>x>at?x-1:x);n.bakugan[slot][kind].push(id);},true);setAttachFrom("");}}>Attach</button>
   </>}
   {section==="Hide Matrix"&&<>
    <p className={styles.hint}>Select a Core, then choose its cell. Occupied cells swap positions.</p>
    <div className={styles.matrix} role="group" aria-label="Hide Matrix cells">{HEX_CELLS.map(cell=>{const occupied=value.placements.findIndex(p=>p.cell===cell.id);return <button key={cell.id} type="button" className={styles.hex} style={{left:(50+(cell.q+cell.r/2)*8.2)+"%",top:(50+cell.r*8.6)+"%"}} aria-label={cell.id+(occupied<0?", empty":", Core "+(occupied+1))} aria-pressed={occupied===coreIndex} data-occupied={occupied>=0||undefined} onClick={()=>change(n=>{const old=n.placements[coreIndex].cell;if(occupied>=0)n.placements[occupied].cell=old;n.placements[coreIndex].cell=cell.id;})}>{occupied<0?"":occupied+1}</button>;})}</div>
    <Row label="Edit Core"><select aria-label="Select Core to position" value={coreIndex} onChange={e=>setCoreIndex(Number(e.target.value))}>{value.placements.map((p,i)=><option key={i} value={i}>{i+1} · {p.seat} {p.core+1}</option>)}</select></Row>
    <p className={styles.hint}>Placement order must start at the centre and remain connected.</p>
    {value.placements.map((item,i)=><div className={styles.core} key={item.seat+":"+item.core}>
      <button type="button" className={styles.coreSelect} aria-pressed={i===coreIndex} onClick={()=>setCoreIndex(i)}>{i+1}. {item.seat} · {item.core+1}</button>
      <select aria-label={"Core "+(i+1)+" catalogue"} value={value.players[item.seat].cores[item.core]} onChange={e=>change(n=>{n.players[item.seat].cores[item.core]=e.target.value;})}>{CORES.map(c=><option key={c.id} value={c.catalogId??c.id}>{coreName(c.catalogId??c.id)}</option>)}</select>
      <div className={styles.actions}><select aria-label={"Core "+(i+1)+" cell"} value={item.cell} onChange={e=>change(n=>{const old=n.placements[i].cell,other=n.placements.findIndex(p=>p.cell===e.target.value);if(other>=0)n.placements[other].cell=old;n.placements[i].cell=e.target.value;})}>{HEX_CELLS.map(c=><option key={c.id} value={c.id}>{c.id}</option>)}</select>
      <select aria-label={"Core "+(i+1)+" holder"} value={item.holder?item.holder.seat+":"+item.holder.slot:""} onChange={e=>change(n=>{const [s,t]=e.target.value.split(":");n.placements[i].holder=s?{seat:s as Seat,slot:Number(t)}:null;})}><option value="">Matrix</option>{SEATS.flatMap(s=>value.players[s].bakugan.map((b,j)=><option key={s+":"+j} value={s+":"+j} disabled={!b.open}>{s} · {cardName(b.character)}</option>))}</select></div>
    </div>)}
   </>}
   {section==="Effects & Batch"&&<>
    <Row label="Player">{sharedSeat}</Row><Row label="Bakugan"><select aria-label="Effect target" value={slot} onChange={e=>setSlot(Number(e.target.value))}>{p.bakugan.map((b,i)=><option key={i} value={i}>{cardName(b.character)}</option>)}</select></Row>
    <Row label="B-Power modifier"><NumberField label="B-Power modifier" min={-10000} max={10000} value={b.power} onChange={v=>bakugan(n=>{n.power=v;})}/></Row>
    <Row label="Damage modifier"><NumberField label="Damage modifier" min={-100} max={100} value={b.damage} onChange={v=>bakugan(n=>{n.damage=v;})}/></Row>
    <Row label="FrostStrike"><NumberField label="FrostStrike" min={0} max={100} value={b.frost} onChange={v=>bakugan(n=>{n.frost=v;})}/></Row>
    <Row label="DoubleStrike"><Check label="DoubleStrike" checked={b.doubleStrike} onChange={v=>bakugan(n=>{n.doubleStrike=v;})}/></Row>
    <Row label="ShadowStrike"><Check label="ShadowStrike" checked={b.shadowStrike} onChange={v=>bakugan(n=>{n.shadowStrike=v;})}/></Row>
    <h3 className={styles.heading}>Batch · bottom to top</h3>
    {value.batch.map((entry,i)=><div key={i} className={styles.line}><span>{entry.seat} · {cardName(value.players[entry.seat].zones.hand[entry.handIndex])}</span><button type="button" className={styles.icon} aria-label={"Remove batch card "+(i+1)} onClick={()=>change(n=>{n.batch.splice(i,1);})}><LucideIcon name="x"/></button></div>)}
    {priorityWindow?<><SeatSelect label="Batch player" value={batchSeat} onChange={s=>{setBatchSeat(s);setBatchIndex("");}}/><select aria-label="Batch Action card" value={batchIndex} onChange={e=>setBatchIndex(e.target.value)}><option value="">Action from hand</option>{value.players[batchSeat].zones.hand.map((id,i)=>CARD_BY_ID.get(id)?.type==="Action"&&!value.batch.some(b=>b.seat===batchSeat&&b.handIndex===i)?<option key={i} value={i}>{cardName(id)} · {i+1}</option>:null)}</select><button type="button" className="bb-button" disabled={batchIndex===""||value.batch.length>=8} onClick={()=>{change(n=>{n.batch.push({seat:batchSeat,handIndex:Number(batchIndex)});});setBatchIndex("");}}>Queue Action</button></>:<p className={styles.hint}>Choose a priority window to queue Actions.</p>}
    <p className={styles.hint}>Actions pay their actual costs. Cards needing announce or payment choices are reserved for interactive testing.</p>
   </>}
   {section==="Randomness"&&<>
    <Row label="Seed"><input aria-label="Random seed" value={seed} maxLength={128} onChange={e=>onSeed(e.target.value)}/></Row>
    <button type="button" className="bb-button" onClick={()=>onSeed(crypto.randomUUID())}><LucideIcon name="refresh-cw" size={16}/> New seed</button>
    <p className={styles.hint}>The seed determines repeatable engine randomness. Roll probabilities are configured per Bakugan.</p>
   </>}
  </fieldset>
  <footer className={styles.footer}>{(error||localError)&&<p role="alert">{error||localError}</p>}<div className={styles.footerActions}>{dirty&&<button type="button" className="bb-button bb-button--quiet" disabled={busy} onClick={()=>{onRevert();setLocalError("");}}>Revert</button>}<button type="button" className="bb-button bb-button--primary" disabled={busy} onClick={onApply}>{busy?"Applying…":"Apply setup"}</button></div></footer>
 </aside>;
}
