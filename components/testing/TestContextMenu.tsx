"use client";
import {useEffect,useState} from "react";
import {TestCardCataloguePicker} from "./TestCardCataloguePicker";
import {TestNumericPopover} from "./TestNumericPopover";
import type {TestCardLocation,TestIntervention} from "../../lib/testing/intervention";
import type {MatchState} from "../../lib/game";
import type {Seat,ScenarioZone} from "../../lib/testing/scenario";
import styles from "./TestContextMenu.module.css";

function shuffled<T>(items:readonly T[]):T[]{const result=[...items];for(let i=result.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[result[i],result[j]]=[result[j],result[i]];}return result;}
export type TestEditorTarget={seat:Seat;zone?:ScenarioZone|"evo"|"gear";cardId?:string;bakuganSlot?:number;coreId?:string;picker?:"add"|"replace"|"character";section?:"Match"|"Players"|"Cards"|"Bakugan"|"Hide Matrix"|"Effects"|"Advanced"};
export type TestContextTarget={seat:Seat;zone?:TestCardLocation["zone"];cardId?:string;bakuganId?:string;coreId?:string;matrix?:boolean;energy?:boolean;stat?:"power"|"damage";match?:boolean;player?:boolean;pendingDamage?:boolean;batch?:boolean};
export function resolveTestContext(match:MatchState,seat:Seat,target:Element|null,matrix=false):TestContextTarget{
 const owner=target?.closest("[data-zone-owner]")?.getAttribute("data-zone-owner");
 const hudId=target?.closest("[data-target-player-id]")?.getAttribute("data-target-player-id");
 const selectedSeat:Seat=hudId?match.players[1].id===hudId?"B":"A":owner==="opponent"?(seat==="A"?"B":"A"):seat;
 const kind=target?.closest("[data-evo-stack]")?"evo":target?.closest("[data-zone-kind]")?.getAttribute("data-zone-kind");
 const zone:TestContextTarget["zone"]=kind==="discard-pile"?"discard":kind==="hero"?"heroes":kind==="baku-gear"?"gear":kind==="hand"||kind==="deck"||kind==="energy"||kind==="evo"?kind:undefined;
 const cell=target?.closest("[data-core-cell]")?.getAttribute("data-core-cell");
 const stat=target?.closest("[data-test-stat]")?.getAttribute("data-test-stat") as "power"|"damage"|undefined;
 return {seat:selectedSeat,zone,cardId:target?.closest("[data-card-id]")?.getAttribute("data-card-id")??undefined,bakuganId:target?.closest("[data-bakugan-id]")?.getAttribute("data-bakugan-id")??(stat?match.selected[match.players[selectedSeat==="A"?0:1].id]:undefined),coreId:match.placements.find(p=>p.cell===cell)?.core.id,matrix:matrix||Boolean(target?.closest("[data-hide-matrix-region]")),energy:Boolean(target?.closest("[data-floating-energy]")),stat,pendingDamage:Boolean(target?.closest("[data-damage-indicator]")),batch:Boolean(target?.closest("[data-batch-presentation]")),match:Boolean(target?.closest("[data-turn-progress-tracker]")),player:Boolean(hudId)};
}
export function TestContextMenu({match,x,y,target,onClose,onEdit,onMatrix,onApply}:{match:MatchState;x:number;y:number;target:TestContextTarget;onClose:()=>void;onEdit:(target:TestEditorTarget)=>void;onMatrix:()=>void;onApply:(edit:TestIntervention)=>Promise<boolean>}){
 const [error,setError]=useState(""),[busy,setBusy]=useState(false),[moving,setMoving]=useState(false),[clearing,setClearing]=useState(false);
 const [catalogue,setCatalogue]=useState<{mode:"add"|"replace"|"character";location:TestCardLocation}|null>(null);
 const [numeric,setNumeric]=useState<"energy"|"power"|"damage"|"pendingDamage"|"turn"|null>(target.pendingDamage?"pendingDamage":target.energy?"energy":target.stat??null);
 const player=match.players[target.seat==="A"?0:1],slot=player.bakugan.findIndex(b=>b.id===target.bakuganId),bakugan=player.bakugan[slot];
 const zone=target.zone;
 const location:TestCardLocation|undefined=zone==="evo"||zone==="gear"?slot>=0?{zone,slot}:undefined:zone?{zone}:undefined;
 const card=target.cardId?([...player.hand,...player.deckCards,...player.discard,...player.energyZone,...player.heroes,...player.bakugan.flatMap(b=>[...b.evoStack,...b.bakuGear??[]])].find(c=>c.id===target.cardId)):undefined;
 const core=match.placements.find(p=>p.core.id===target.coreId);
 const focus:TestEditorTarget={seat:target.seat,zone,cardId:card?.id,bakuganSlot:slot>=0?slot:undefined,coreId:core?.core.id};
 useEffect(()=>{const escape=(e:KeyboardEvent)=>{if(e.key==="Escape"&&!catalogue&&!numeric&&!busy)onClose();};window.addEventListener("keydown",escape);return()=>window.removeEventListener("keydown",escape);},[onClose,catalogue,numeric,busy]);
 const apply=async(edit:TestIntervention,close=true)=>{if(busy)return false;setBusy(true);setError("");try{const ok=await onApply(edit);if(ok&&close)onClose();else if(!ok)setError("Change could not be applied. Check the target and try again.");return ok;}catch(e){setError(e instanceof Error?e.message:"Change could not be applied.");return false;}finally{setBusy(false);}};
 const option=(label:string,action:()=>void,disabled=false)=><button type="button" onClick={action} disabled={disabled||busy}>{label}</button>;
 if(numeric==="energy")return <TestNumericPopover label="Floating Energy" value={player.energy} x={x} y={y} onClose={onClose} onApply={value=>value===player.energy?Promise.resolve(true):apply({label:"Set floating Energy",edits:[{type:"set",scope:"player",seat:target.seat,field:"energy",value}]},false)}/>;
 if(numeric==="pendingDamage"||numeric==="turn"){const field=numeric;return <TestNumericPopover label={field==="turn"?"Turn":"Pending damage"} value={match[field]} min={0} max={100000} x={x} y={y} onClose={onClose} onApply={value=>value===match[field]?Promise.resolve(true):apply({label:field==="turn"?"Set turn":"Set pending damage",edits:[{type:"set",scope:"match",field,value}]},false)}/>;}
 if(numeric&&bakugan)return <TestNumericPopover label={numeric==="power"?"B-Power adjustment":"Damage adjustment"} value={0} min={-10000} max={10000} commitOnStep={false} step={numeric==="power"?100:1} x={x} y={y} onClose={onClose} onApply={amount=>amount===0?Promise.resolve(true):apply({label:"Adjust "+numeric,edits:[{type:"adjust",bakuganId:bakugan.id,stat:numeric,amount}]},false)}/>;
 if(catalogue)return <><TestCardCataloguePicker mode={catalogue.mode} zone={catalogue.location} bakugan={bakugan} onClose={()=>{if(!busy)onClose();}} onSelect={async selection=>{const edits=selection.map(({card:chosen,quantity})=>catalogue.mode==="replace"?{type:"replace-card" as const,seat:target.seat,cardId:target.cardId!,catalogId:chosen.catalogId}:catalogue.mode==="character"?{type:"replace-bakugan" as const,seat:target.seat,slot,catalogId:chosen.catalogId}:{type:"add-card" as const,seat:target.seat,catalogId:chosen.catalogId,to:catalogue.location,quantity});await apply({label:catalogue.mode==="add"?"Add cards":"Replace card",edits});}}/>{error&&<p role="alert" style={{position:"fixed",bottom:8,left:8,zIndex:51000,background:"var(--bb-page)",padding:12}}>{error}</p>}</>;
 return <div className={styles.overlay} onPointerDown={e=>{if(e.target===e.currentTarget&&!busy)onClose();}} onContextMenu={e=>{e.preventDefault();e.stopPropagation();}}><div className={styles.menu} role="menu" aria-label="Testing context actions" style={{left:Math.max(8,Math.min(x,window.innerWidth-275)),top:Math.max(8,Math.min(y,window.innerHeight-340))}}>
 <strong>{target.matrix?"Hide Matrix":card?.displayName??bakugan?.name??core?.core.name??(zone?zone[0].toUpperCase()+zone.slice(1):target.match?"Match":target.player?player.name:"Testing")}</strong>
 {target.matrix&&option("Edit",onMatrix)}
 {!target.matrix&&target.coreId&&option("Edit Hide Matrix",onMatrix)}
 {core?.attachedTo&&option("Detach BakuCore",()=>void apply({label:"Detach BakuCore",edits:[{type:"attach-core",coreId:core.core.id,bakuganId:null}]}))}
 {card&&<>
 {option("Duplicate",()=>void apply({label:"Duplicate card",edits:[{type:"duplicate-card",seat:target.seat,cardId:card.id}]}))}
 {option("Replace",()=>{if(location)setCatalogue({mode:"replace",location});},!location)}
 {option("Move to…",()=>setMoving(v=>!v))}
 {moving&&<div className={styles.subMenu}>{(["hand","deck","discard","energy","heroes"] as const).map(to=>option(to[0].toUpperCase()+to.slice(1),()=>void apply({label:"Move card",edits:[{type:"move-card",seat:target.seat,cardId:card.id,to:{zone:to}}]}),zone===to))}</div>}
 {zone==="energy"&&option(player.unchargedEnergyIds?.includes(card.id)?"Charge":"Uncharge",()=>void apply({label:"Change Energy orientation",edits:[{type:"set",scope:"player",seat:target.seat,field:"unchargedEnergyIds",value:player.unchargedEnergyIds?.includes(card.id)?player.unchargedEnergyIds.filter(id=>id!==card.id):[...(player.unchargedEnergyIds??[]),card.id]}]}))}
 {option("Delete",()=>void apply({label:"Delete card",edits:[{type:"remove-card",seat:target.seat,cardId:card.id}]}))}
 </>}
 {location&&<>
 {option("Browse / edit zone",()=>onEdit({...focus,section:"Cards"}))}
 {option("Add cards",()=>setCatalogue({mode:"add",location}))}
 {zone==="deck"&&option("Shuffle",()=>{const ids=shuffled(player.deckCards.map(c=>c.id));void apply({label:"Shuffle deck",edits:[{type:"reorder-zone",seat:target.seat,zone:location,cardIds:ids}]});},player.deckCards.length<2)}
 {option("Clear zone",()=>setClearing(v=>!v))}
 {clearing&&option("Confirm clear zone",()=>void apply({label:"Clear zone",edits:[{type:"clear-zone",seat:target.seat,zone:location}]}))}
 </>}
 {bakugan&&<>
 {option("Edit properties",()=>onEdit({...focus,section:"Bakugan"}))}
 {option("Replace Character",()=>setCatalogue({mode:"character",location:{zone:"hand"}}))}
 {option(bakugan.open?"Close Bakugan":"Open Bakugan",()=>void apply({label:"Change Bakugan open state",edits:[{type:"set",scope:"bakugan",seat:target.seat,slot,field:"open",value:!bakugan.open}]}))}
 {option("Adjust B-Power",()=>setNumeric("power"))}
 {option("Adjust Damage",()=>setNumeric("damage"))}
 {option("Add Evolution",()=>setCatalogue({mode:"add",location:{zone:"evo",slot}}))}
 {option("Add Baku-Gear",()=>setCatalogue({mode:"add",location:{zone:"gear",slot}}))}
 </>}
 {target.player&&<>{option("Edit player",()=>onEdit({...focus,section:"Players"}))}{option("Floating Energy",()=>setNumeric("energy"))}{option("Set priority",()=>void apply({label:"Set priority",edits:[{type:"set",scope:"match",field:"priority",value:player.id}]}),match.priority===player.id)}</>}
 {target.match&&<>{option("Edit turn",()=>setNumeric("turn"))}{option("Edit match",()=>onEdit({...focus,section:"Match"}))}</>}
 {target.batch&&option("Edit Batch",()=>onEdit({...focus,section:"Effects"}))}
 {!target.matrix&&!card&&!bakugan&&!location&&!target.player&&!target.match&&!target.batch&&!core&&option("Edit current state",()=>onEdit({seat:target.seat,section:"Match"}))}
 {error&&<p role="alert">{error}</p>}
 </div></div>;
}
