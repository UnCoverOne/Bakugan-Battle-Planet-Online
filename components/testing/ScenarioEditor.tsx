"use client";
import {TestingWindow} from "./TestingWindow";
import {TestNumberField as NumberField,TestSeatSwitch} from "./TestPropertyControls";
import {useEffect,useRef,useState,type ReactNode} from "react";
import {useTestingCatalogue} from "./TestingCatalogueContext";
import {testCharacterSelection} from "../../lib/testing/draft-presets";
import {PHASE_LABELS,SCENARIO_PHASES,ZONES,ZONE_LABELS,scenarioCardCount,type Seat,type ScenarioConfig,type ScenarioPlayer,type ScenarioZone,type ScenarioBakugan} from "../../lib/testing/scenario";
import {changeScenarioPhase,moveScenarioCard} from "../../lib/testing/scenario-model";
import {LucideIcon} from "../design-system/LucideIcon";
import {ZoneCardGallery} from "../gameplay/CardZoneBrowser";
import styles from "./ScenarioEditor.module.css";
import {TestCardCataloguePicker} from "./TestCardCataloguePicker";
import {createPortal} from "react-dom";

type Section="Match"|"Players"|"Card zones"|"Bakugan"|"Hide Matrix"|"Effects & Batch";
const sections:Section[]=["Match","Players","Card zones","Bakugan","Hide Matrix","Effects & Batch"];
function Row({label,children}:{label:string;children:ReactNode}){return <div className={styles.property}><span>{label}</span><div>{children}</div></div>;}
function Check({label,checked,onChange}:{label:string;checked:boolean;onChange:(v:boolean)=>void}){return <input data-bb-control="choice" aria-label={label} type="checkbox" checked={checked} onChange={e=>onChange(e.target.checked)}/>;}
function SeatSelect({label,value,onChange}:{label:string;value:Seat;onChange:(s:Seat)=>void}){return <select data-bb-control="field" aria-label={label} value={value} onChange={e=>onChange(e.target.value as Seat)}><option value="A">Player A</option><option value="B">Player B</option></select>;}
export function ScenarioEditor({value,seed,busy,dirty,error,onChange,onSeed,onApply,onRevert,onClose,onEditMatrix}:{value:ScenarioConfig;seed:string;busy:boolean;dirty:boolean;error:string;onChange:(v:ScenarioConfig)=>void;onSeed:(s:string)=>void;onApply:()=>void;onRevert:()=>void;onClose:()=>void;onEditMatrix:()=>void}){
 const {byId}=useTestingCatalogue();
 const cardName=(id:string)=>byId.get(id)?.displayName??id;
 const [section,setSection]=useState<Section>("Match"),[seat,setSeat]=useState<Seat>("A"),[zone,setZone]=useState<ScenarioZone>("hand"),[index,setIndex]=useState(0),[slot,setSlot]=useState(0),[moveTo,setMoveTo]=useState<ScenarioZone>("deck"),[attachFrom,setAttachFrom]=useState(""),[batchSeat,setBatchSeat]=useState<Seat>("A"),[batchIndex,setBatchIndex]=useState(""),[localError,setLocalError]=useState("");
 const first=useRef<HTMLButtonElement>(null);
 const [picker,setPicker]=useState<"replace"|"character"|null>(null);
 useEffect(()=>{first.current?.focus();},[]);
 const p=value.players[seat],b=p.bakugan[slot],cards=p.zones[zone],selected=Math.min(index,Math.max(0,cards.length-1)),card=cards[selected]?byId.get(cards[selected]):undefined;
 function change(fn:(next:ScenarioConfig)=>void){const next=structuredClone(value);fn(next);onChange(next);setLocalError("");}
 function player(fn:(next:ScenarioPlayer)=>void,clearBatch=false){change(next=>{fn(next.players[seat]);if(clearBatch&&next.batch.length){next.batch=[];}});if(clearBatch&&value.batch.length)setLocalError("Batch queue cleared after changing card assignments.");}
 function bakugan(fn:(next:ScenarioBakugan)=>void){player(next=>fn(next.bakugan[slot]));}
 function move(target:ScenarioZone,toIndex?:number,sourceIndex=selected){
  try{const next=structuredClone(value);next.players[seat]=moveScenarioCard(p,zone,sourceIndex,target,toIndex);next.batch=[];onChange(next);setIndex(toIndex===undefined?Math.max(0,selected-1):toIndex);setLocalError(value.batch.length?"Batch queue cleared after changing card order.":"");}catch(cause){setLocalError(String(cause));}
 }
 function changeSection(s:Section){setSection(s);setLocalError("");setAttachFrom("");}
 const sharedSeat=<TestSeatSwitch label="Configure player" value={seat} onChange={s=>{setSeat(s);setIndex(0);setSlot(0);setAttachFrom("");}}/>;
 const attachmentChoices=ZONES.flatMap(z=>p.zones[z].flatMap((id,i)=>byId.get(id)?.type==="Evo"||byId.get(id)?.type==="Baku-Gear"?[{zone:z,index:i,id}]:[]));
 const priorityWindow=["preRoll","power","endPlay"].includes(value.phase);
 return <TestingWindow label="Scenario setup" onClose={onClose} hidden={Boolean(picker)} className={styles.editor}>
  <header className={styles.header}><h2>Setup</h2><button data-bb-control="button" ref={first} type="button" className={styles.icon} aria-label="Close setup" onClick={onClose}><LucideIcon name="x"/></button></header>
  <nav className={styles.tabs} aria-label="Configuration">{sections.map(s=><button data-bb-control="button" type="button" key={s} aria-current={section===s?"page":undefined} onClick={()=>changeSection(s)}>{s}</button>)}</nav>
  <fieldset className={styles.body} disabled={busy}>
   {section==="Match"&&<>
    <Row label="Name"><input data-bb-control="field" aria-label="Scenario name" value={value.name} maxLength={80} onChange={e=>change(n=>{n.name=e.target.value;})}/></Row>
    <Row label="Format"><select data-bb-control="field" aria-label="Match format" value={value.format} onChange={e=>change(n=>{n.format=e.target.value as ScenarioConfig["format"];})}><option value="bo1">Best of 1</option><option value="bo3">Best of 3</option></select></Row>
    <Row label="Turn"><NumberField label="Turn" min={1} max={100} value={value.turn} onChange={v=>change(n=>{n.turn=v;})}/></Row>
    <Row label="Phase"><select data-bb-control="field" aria-label="Phase" value={value.phase} onChange={e=>{onChange(changeScenarioPhase(value,e.target.value as ScenarioConfig["phase"]));setLocalError(value.batch.length?"Batch queue cleared after changing phase.":"");}}>{SCENARIO_PHASES.map(phase=><option key={phase} value={phase}>{PHASE_LABELS[phase]}</option>)}</select></Row>
    <Row label="Starting player"><SeatSelect label="Starting player" value={value.starting} onChange={s=>change(n=>{n.starting=s;})}/></Row>
    <Row label="Priority"><SeatSelect label="Priority" value={value.priority} onChange={s=>change(n=>{n.priority=s;})}/></Row>
     <Row label="Seed"><input data-bb-control="field" aria-label="Random seed" value={seed} maxLength={128} onChange={e=>onSeed(e.target.value)}/><button data-bb-control="button" type="button" className={styles.icon} title="New seed" aria-label="New seed" onClick={()=>onSeed(crypto.randomUUID())}><LucideIcon name="refresh-cw" size={16}/></button></Row>
   </>}
   {section==="Players"&&<>
    <Row label="Player">{sharedSeat}</Row>
    <Row label="Name"><input data-bb-control="field" aria-label="Player name" value={p.name} maxLength={40} onChange={e=>player(n=>{n.name=e.target.value;})}/></Row>
    <Row label="Floating Energy"><NumberField label="Floating Energy" min={0} max={100} value={p.energy} onChange={v=>player(n=>{n.energy=v;})}/></Row>
    <Row label="Energized"><Check label="Energized this turn" checked={p.energized} onChange={v=>player(n=>{n.energized=v;})}/></Row>
    <Row label="Selected Bakugan"><select data-bb-control="field" aria-label="Selected Bakugan" value={p.selected??""} onChange={e=>player(n=>{n.selected=e.target.value===""?null:Number(e.target.value);})}><option value="">None</option>{p.bakugan.map((b,i)=><option key={i} value={i}>{cardName(b.character)}</option>)}</select></Row>
    <Row label="Main Deck cards"><output>{scenarioCardCount(p)} / 40</output></Row>
   </>}
   {section==="Card zones"&&<>
    <Row label="Player">{sharedSeat}</Row>
    <div className={styles.zones} aria-label="Card zones">{ZONES.map(z=><button data-bb-control="button" type="button" key={z} aria-current={zone===z?"page":undefined} onClick={()=>{setZone(z);setIndex(0);}}>{ZONE_LABELS[z]} <small>{p.zones[z].length}</small></button>)}</div>
    {cards.length?<ZoneCardGallery cards={cards.flatMap((id,i)=>{const entry=byId.get(id);return entry?[{...entry,id:String(i)}]:[];})} selectedId={String(selected)} busy={busy} onSelect={id=>setIndex(Number(id))} onContextMenu={(id,event)=>{event.preventDefault();setIndex(Number(id));}} onMove={(id,at)=>move(zone,at,Number(id))}/>:<p className={styles.empty}>Empty zone</p>}
    {card&&<>
     <strong className={styles.cardTitle}>{card.displayName}</strong>
     <div className={styles.actions}><button data-bb-control="button" type="button" className={styles.icon} aria-label="Move card earlier" disabled={!selected} onClick={()=>move(zone,selected-1)}><LucideIcon name="arrow-left"/></button><button data-bb-control="button" type="button" className={styles.icon} aria-label="Move card later" disabled={selected===cards.length-1} onClick={()=>move(zone,selected+1)}><LucideIcon name="arrow-right"/></button><select data-bb-control="field" aria-label="Destination zone" value={moveTo} onChange={e=>setMoveTo(e.target.value as ScenarioZone)}>{ZONES.map(z=><option key={z} value={z}>{ZONE_LABELS[z]}</option>)}</select><button type="button" className="bb-button" disabled={zone===moveTo} onClick={()=>move(moveTo)}>Move</button></div>
     {zone==="energy"&&<Row label="Uncharged"><Check label="Uncharged Energy card" checked={p.uncharged.includes(selected)} onChange={v=>player(n=>{n.uncharged=v?[...n.uncharged,selected].sort((a,b)=>a-b):n.uncharged.filter(i=>i!==selected);})}/></Row>}

     <button type="button" className="bb-button" onClick={()=>setPicker("replace")}>Replace card</button>
    </>}
   </>}
   {section==="Bakugan"&&<>
    <Row label="Player">{sharedSeat}</Row>
    <div className={styles.zones}>{p.bakugan.map((item,i)=><button data-bb-control="button" type="button" key={i} aria-current={i===slot?"page":undefined} onClick={()=>{setSlot(i);setAttachFrom("");}}>{i+1}</button>)}</div>

     <Row label="Character"><button type="button" className="bb-button" onClick={()=>setPicker("character")}>{cardName(b.character)}{b.fused?" · Fused":""} <LucideIcon name="refresh-cw" size={16}/></button></Row>
    <Row label="Open"><Check label="Open Bakugan" checked={b.open} onChange={v=>change(n=>{n.players[seat].bakugan[slot].open=v;if(!v)for(const core of n.placements)if(core.holder?.seat===seat&&core.holder.slot===slot)core.holder=null;})}/></Row>
    <Row label="Roll accuracy %"><NumberField label="Roll accuracy" min={0} max={100} value={b.accuracy} onChange={v=>bakugan(n=>{n.accuracy=v;})}/></Row>
    <Row label="Double Core %"><NumberField label="Double Core chance" min={0} max={100} value={b.doubleCore} onChange={v=>bakugan(n=>{n.doubleCore=v;})}/></Row>
    {(["evo","gear"] as const).map(kind=><div key={kind} className={styles.group}><h3>{kind==="evo"?"Evolutions":"Baku-Gear"}</h3>{b[kind].map((id,i)=><div className={styles.line} key={i}><span>{cardName(id)}</span><button data-bb-control="button" type="button" className={styles.icon} aria-label={"Return "+cardName(id)+" to deck"} onClick={()=>player(n=>{const [id]=n.bakugan[slot][kind].splice(i,1);n.zones.deck.push(id);},true)}><LucideIcon name="undo-2"/></button></div>)}</div>)}
    <select data-bb-control="field" aria-label="Attachment from card zone" value={attachFrom} onChange={e=>setAttachFrom(e.target.value)}><option value="">Select Evo or Gear from zones</option>{attachmentChoices.map(a=><option key={a.zone+":"+a.index} value={a.zone+":"+a.index}>{cardName(a.id)} · {ZONE_LABELS[a.zone]} {a.index+1}</option>)}</select>
    <button type="button" className="bb-button" disabled={!attachFrom} onClick={()=>{const [z,i]=attachFrom.split(":") as [ScenarioZone,string];const at=Number(i),id=p.zones[z][at],kind=byId.get(id)?.type==="Evo"?"evo":"gear";if(!id)return;player(n=>{n.zones[z].splice(at,1);if(z==="energy")n.uncharged=n.uncharged.filter(x=>x!==at).map(x=>x>at?x-1:x);n.bakugan[slot][kind].push(id);},true);setAttachFrom("");}}>Attach</button>
   </>}
   {section==="Hide Matrix"&&<><button type="button" className="bb-button bb-button--primary" onClick={onEditMatrix}>Edit Hide Matrix</button><p className={styles.hint}>Starting scenarios require twelve connected BakuCores.</p></>}
   {section==="Effects & Batch"&&<>
    <Row label="Player">{sharedSeat}</Row><Row label="Bakugan"><select data-bb-control="field" aria-label="Effect target" value={slot} onChange={e=>setSlot(Number(e.target.value))}>{p.bakugan.map((b,i)=><option key={i} value={i}>{cardName(b.character)}</option>)}</select></Row>
    <Row label="B-Power modifier"><NumberField label="B-Power modifier" min={-10000} max={10000} value={b.power} onChange={v=>bakugan(n=>{n.power=v;})}/></Row>
    <Row label="Damage modifier"><NumberField label="Damage modifier" min={-100} max={100} value={b.damage} onChange={v=>bakugan(n=>{n.damage=v;})}/></Row>
    <Row label="FrostStrike"><NumberField label="FrostStrike" min={0} max={100} value={b.frost} onChange={v=>bakugan(n=>{n.frost=v;})}/></Row>
    <Row label="DoubleStrike"><Check label="DoubleStrike" checked={b.doubleStrike} onChange={v=>bakugan(n=>{n.doubleStrike=v;})}/></Row>
    <Row label="ShadowStrike"><Check label="ShadowStrike" checked={b.shadowStrike} onChange={v=>bakugan(n=>{n.shadowStrike=v;})}/></Row>
    <h3 className={styles.heading}>Batch · bottom to top</h3>
    {value.batch.map((entry,i)=><div key={i} className={styles.line}><span>{entry.seat} · {cardName(value.players[entry.seat].zones.hand[entry.handIndex])}</span><button data-bb-control="button" type="button" className={styles.icon} aria-label={"Remove batch card "+(i+1)} onClick={()=>change(n=>{n.batch.splice(i,1);})}><LucideIcon name="x"/></button></div>)}
    {priorityWindow?<><SeatSelect label="Batch player" value={batchSeat} onChange={s=>{setBatchSeat(s);setBatchIndex("");}}/><select data-bb-control="field" aria-label="Batch Action card" value={batchIndex} onChange={e=>setBatchIndex(e.target.value)}><option value="">Action from hand</option>{value.players[batchSeat].zones.hand.map((id,i)=>byId.get(id)?.type==="Action"&&!value.batch.some(b=>b.seat===batchSeat&&b.handIndex===i)?<option key={i} value={i}>{cardName(id)} · {i+1}</option>:null)}</select><button type="button" className="bb-button" disabled={batchIndex===""||value.batch.length>=8} onClick={()=>{change(n=>{n.batch.push({seat:batchSeat,handIndex:Number(batchIndex)});});setBatchIndex("");}}>Queue Action</button></>:<p className={styles.hint}>Choose a priority window to queue Actions.</p>}
    <p className={styles.hint}>Actions pay their actual costs. Cards needing announce or payment choices are reserved for interactive testing.</p>
   </>}
   
  </fieldset>
  <footer className={styles.footer}>{(error||localError)&&<p role="alert">{error||localError}</p>}<div className={styles.footerActions}>{dirty&&<button type="button" className="bb-button bb-button--quiet" disabled={busy} onClick={()=>{onRevert();setLocalError("");}}>Revert</button>}<button type="button" className="bb-button bb-button--primary" disabled={busy} onClick={onApply}>{busy?"Applying…":"Apply setup"}</button></div></footer>
 {picker&&createPortal(<TestCardCataloguePicker mode={picker} zone={{zone}} maxSelections={1} onClose={()=>setPicker(null)} onSelect={selection=>{const chosen=selection[0]?.card;if(!chosen)return;if(picker==="character"){const choice=testCharacterSelection(chosen.catalogId,byId);if(!choice){setLocalError("Unknown Character.");return;}bakugan(n=>{n.character=choice.character.character.catalogId;n.fused=choice.fused?true:undefined;n.accuracy=choice.character.rollAccuracy;n.doubleCore=choice.character.doubleCoreChance;});}else player(n=>{n.zones[zone][selected]=chosen.catalogId;},true);setPicker(null);}}/>,document.body)}
 </TestingWindow>;
}
