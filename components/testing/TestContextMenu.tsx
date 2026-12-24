"use client";
import {useEffect,useState} from "react";
import {TestCardCataloguePicker} from "./TestCardCataloguePicker";
import type {TestCardLocation} from "../../lib/testing/intervention";
import type {MatchState} from "../../lib/game";
import type {TestIntervention} from "../../lib/testing/intervention";
import type {Seat,ScenarioZone} from "../../lib/testing/scenario";
import styles from "./TestContextMenu.module.css";

type Target={seat:Seat;zone?:ScenarioZone|"evo"|"gear";cardId?:string;bakuganSlot?:number;coreId?:string;picker?:"add"|"replace"|"character"};
export function TestContextMenu({match,seat,x,y,target,onClose,onEdit,onActions,onTimeline,onApply}:{
 match:MatchState;seat:Seat;x:number;y:number;target:Element|null;onClose:()=>void;
 onEdit:(target?:Target)=>void;onActions:()=>void;onTimeline:()=>void;onApply:(edit:TestIntervention)=>Promise<boolean>;
}){
 const [error,setError]=useState("");
 const [catalogue,setCatalogue]=useState<TestCardLocation|null>(null);
 const [adding,setAdding]=useState(false);
 const [adjustStat,setAdjustStat]=useState<"power"|"damage"|null>(null);
 const [adjustAmount,setAdjustAmount]=useState("100");
 const node=target?.closest<HTMLElement>("[data-zone-kind],[data-core-cell],[data-bakugan-id],[data-card-id],[data-evo-stack]");
 const owner=node?.closest<HTMLElement>("[data-zone-owner]")?.dataset.zoneOwner??"player";
 const selectedSeat:Seat=owner==="opponent"?(seat==="A"?"B":"A"):seat;
 const player=match.players[selectedSeat==="A"?0:1];
 const zoneKind=node?.closest<HTMLElement>("[data-evo-stack]")?"evo":node?.closest<HTMLElement>("[data-zone-kind]")?.dataset.zoneKind;
 const zone:ScenarioZone|"evo"|"gear"|undefined=zoneKind==="hand"?"hand":zoneKind==="deck"?"deck":zoneKind==="discard-pile"?"discard":zoneKind==="hero"?"heroes":zoneKind==="energy"?"energy":zoneKind==="baku-gear"?"gear":zoneKind==="evo"?"evo":undefined;
 const targetId=target?.closest<HTMLElement>("[data-card-id]")?.dataset.cardId;
 const card=targetId?([...player.hand,...player.deckCards,...player.discard,...player.energyZone,...player.heroes].find(c=>c.id===targetId)??player.bakugan.flatMap(b=>[...b.evoStack,...b.bakuGear??[]]).find(c=>c.id===targetId)):undefined;
 const cell=target?.closest<HTMLElement>("[data-core-cell]")?.dataset.coreCell;
 const core=cell?match.placements.find(p=>p.cell===cell):undefined;
 const bakuganId=target?.closest<HTMLElement>("[data-bakugan-id]")?.dataset.bakuganId;
 const bakuganSlot=player.bakugan.findIndex(b=>b.id===bakuganId);
 const focus:Target={seat:selectedSeat,...(zone?{zone}:{}),...(card?{cardId:card.id}:{}),...(core?{coreId:core.core.id}:{}),...(bakuganSlot>=0?{bakuganSlot}:{})};
 const location=zone==="evo"||zone==="gear"?(bakuganSlot>=0?{zone,slot:bakuganSlot}:undefined):zone?{zone}:undefined;
 const zoneCards=zone==="hand"?player.hand:zone==="deck"?player.deckCards:zone==="discard"?player.discard:zone==="energy"?player.energyZone:zone==="heroes"?player.heroes:zone==="evo"&&bakuganSlot>=0?player.bakugan[bakuganSlot].evoStack:zone==="gear"&&bakuganSlot>=0?player.bakugan[bakuganSlot].bakuGear??[]:[];
 useEffect(()=>{
  const escape=(event:KeyboardEvent)=>{if(event.key==="Escape")onClose();};
  const scroll=()=>{if(!catalogue)onClose();};
  window.addEventListener("keydown",escape);
  window.addEventListener("scroll",scroll,true);
  return()=>{window.removeEventListener("keydown",escape);window.removeEventListener("scroll",scroll,true);};
 },[onClose,catalogue]);
 const execute=async(edit:TestIntervention)=>{try{setError("");const ok=await onApply(edit);if(ok)onClose();else setError("Intervention could not be applied. Check the testing state and try again.");}catch(e){setError(e instanceof Error?e.message:"Intervention rejected.");}};
 const option=(label:string,action:()=>void,disabled=false)=><button type="button" disabled={disabled} onClick={action}>{label}</button>;
 const submitAdjustment=()=>{
  const amount=Number(adjustAmount);
  if(!adjustStat||bakuganSlot<0||!Number.isSafeInteger(amount)||!amount||Math.abs(amount)>10000){setError("Enter a nonzero whole-number adjustment between -10,000 and 10,000.");return;}
  void execute({label:"Adjust "+(adjustStat==="power"?"B-Power":"Damage"),edits:[{type:"adjust",bakuganId:player.bakugan[bakuganSlot].id,stat:adjustStat,amount}]});
 };
 if(catalogue)return <>
  <TestCardCataloguePicker mode="add" zone={catalogue} bakugan={typeof catalogue.slot==="number"?player.bakugan[catalogue.slot]:undefined} onClose={()=>{if(!adding)onClose();}} onSelect={async selection=>{
   if(adding)return;
   setAdding(true);setError("");
   try{const ok=await onApply({label:"Add cards from catalogue",edits:selection.map(({card,quantity})=>({type:"add-card",seat:selectedSeat,catalogId:card.catalogId,to:catalogue,quantity}))});if(ok)onClose();else setError("Cards could not be added. Check the testing state and try again.");}catch(e){setError(e instanceof Error?e.message:"Intervention rejected.");}finally{setAdding(false);}
  }}/>
  {error&&<p role="alert" style={{position:"fixed",bottom:8,left:8,zIndex:10000,background:"var(--bb-surface)",padding:12}}>{error}</p>}
 </>;
 return <div className={styles.overlay} onPointerDown={event=>{if(event.target===event.currentTarget)onClose();}} role="presentation">
  <div className={styles.menu} role="menu" aria-label="Testing context actions" style={{left:Math.max(8,Math.min(x,window.innerWidth-275)),top:Math.max(8,Math.min(y,window.innerHeight-340))}}>
   <strong>{card?.displayName??(bakuganSlot>=0?player.bakugan[bakuganSlot].name:core?.core.name??(zone?zone+" zone":"Testing actions"))}</strong>
   <small style={{display:"block",padding:"4px 8px",color:"var(--bb-muted)"}}>“Apply now” changes the test immediately. “Edit…” opens the staged review.</small>
   {card&&<>
    {option("Apply now · Duplicate card",()=>void execute({label:"Duplicate card",edits:[{type:"duplicate-card",seat:selectedSeat,cardId:card.id}]}))}
    {option("Apply now · Remove card",()=>void execute({label:"Remove card",edits:[{type:"remove-card",seat:selectedSeat,cardId:card.id}]}))}
    {option("Replace card…",()=>onEdit({...focus,picker:"replace"}))}
    {option("Move / reorder card…",()=>onEdit(focus))}
   </>}
   {zone&&<>
    {option("Add cards from catalogue…",()=>{if(location)setCatalogue(location);},!location)}
    {option("Apply now · Clear zone",()=>{if(location)void execute({label:"Clear "+zone,edits:[{type:"clear-zone",seat:selectedSeat,zone:location}]});},!location||!zoneCards.length)}
   </>}
   {bakuganSlot>=0&&option("Edit Bakugan / attachments…",()=>onEdit({seat:selectedSeat,bakuganSlot}))}
   {bakuganSlot>=0&&option("Adjust B-Power…",()=>{setAdjustStat("power");setAdjustAmount("100");setError("");})}
   {bakuganSlot>=0&&option("Adjust Damage…",()=>{setAdjustStat("damage");setAdjustAmount("1");setError("");})}
   {adjustStat&&bakuganSlot>=0&&<form className={styles.adjust} onSubmit={event=>{event.preventDefault();submitAdjustment();}}>
    <label>{adjustStat==="power"?"B-Power adjustment":"Damage adjustment"}<input type="number" aria-label="Stat adjustment amount" min={-10000} max={10000} step={1} value={adjustAmount} onChange={event=>setAdjustAmount(event.target.value)} autoFocus/></label>
    <div><button type="submit">Apply now</button><button type="button" onClick={()=>setAdjustStat(null)}>Cancel</button></div>
   </form>}
   {bakuganSlot>=0&&option("Add Evolution…",()=>setCatalogue({zone:"evo",slot:bakuganSlot}))}
   {bakuganSlot>=0&&option("Add Baku-Gear…",()=>setCatalogue({zone:"gear",slot:bakuganSlot}))}
   {bakuganSlot>=0&&option(player.bakugan[bakuganSlot].open?"Apply now · Close Bakugan":"Apply now · Open Bakugan",()=>void execute({label:"Change Bakugan open state",edits:[{type:"set",scope:"bakugan",seat:selectedSeat,slot:bakuganSlot,field:"open",value:!player.bakugan[bakuganSlot].open}]}))}
   {bakuganSlot>=0&&option("Replace Character…",()=>onEdit({seat:selectedSeat,bakuganSlot,picker:"character"}))}
   {core&&option("Move / replace BakuCore…",()=>onEdit(focus))}
   {core&&option("Attach / detach BakuCore…",()=>onEdit(focus))}
   {core?.attachedTo&&option("Apply now · Detach BakuCore",()=>void execute({label:"Detach BakuCore",edits:[{type:"attach-core",coreId:core.core.id,bakuganId:null}]}))}
   {option("Edit current state with review…",()=>onEdit({seat:selectedSeat}))}
   {option("Available gameplay actions",onActions)}
   {option("Testing timeline",onTimeline)}
   {error&&<p role="alert">{error}</p>}
  </div>
 </div>;
}
