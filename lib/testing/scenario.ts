/** Declarative, bounded setup data. No runtime state, rule code, credentials or instance IDs. */
export const SCENARIO_PHASES=["draw","energize","selection","preRoll","target","power","endPlay"] as const;
export type ScenarioPhase=typeof SCENARIO_PHASES[number];
export const PHASE_LABELS:Record<ScenarioPhase,string>={draw:"Draw",energize:"Energize",selection:"Selection",preRoll:"Pre-roll",target:"Roll targeting",power:"Power",endPlay:"End Play"};
export const SEATS=["A","B"] as const;
export type Seat=typeof SEATS[number];
export const ZONES=["hand","deck","energy","discard","heroes"] as const;
export type ScenarioZone=typeof ZONES[number];
export const ZONE_LABELS:Record<ScenarioZone,string>={hand:"Hand",deck:"Deck",energy:"Energy",discard:"Discard",heroes:"Heroes"};
export type ScenarioBakugan={character:string;open:boolean;fused?:true;evo:string[];gear:string[];power:number;damage:number;frost:number;doubleStrike:boolean;shadowStrike:boolean;accuracy:number;doubleCore:number};
export type ScenarioPlayer={name:string;zones:Record<ScenarioZone,string[]>;bakugan:ScenarioBakugan[];cores:string[];energy:number;uncharged:number[];selected:number|null;energized:boolean};
export type ScenarioPlacement={seat:Seat;core:number;cell:string;holder:{seat:Seat;slot:number}|null};
export type ScenarioBatchEntry={seat:Seat;handIndex:number};
export type ScenarioConfig={name:string;format:"bo1"|"bo3";turn:number;phase:ScenarioPhase;starting:Seat;priority:Seat;players:Record<Seat,ScenarioPlayer>;placements:ScenarioPlacement[];batch:ScenarioBatchEntry[]};
export const SCENARIO_MAX_BYTES=32768;
export const SCENARIO_MAX_SAVED=40;
const record=(v:unknown,path:string):Record<string,unknown>=>{if(!v||typeof v!=="object"||Array.isArray(v))throw Error(path+": expected an object.");return v as Record<string,unknown>;};
const array=(v:unknown,path:string,max:number):unknown[]=>{if(!Array.isArray(v)||v.length>max)throw Error(path+": expected a list of at most "+max+" items.");return v;};
const str=(v:unknown,path:string,max=80):string=>{if(typeof v!=="string"||!v.trim()||v.length>max||/[\u0000-\u001f\u007f]/.test(v))throw Error(path+": invalid text.");return v.trim();};
const id=(v:unknown,path:string)=>{const s=str(v,path);if(!/^[a-zA-Z0-9._:-]+$/.test(s))throw Error(path+": invalid catalogue ID.");return s;};
const num=(v:unknown,path:string,min:number,max:number):number=>{if(typeof v!=="number"||!Number.isSafeInteger(v)||v<min||v>max)throw Error(path+": expected "+min+"–"+max+".");return v;};
const bool=(v:unknown,path:string):boolean=>{if(typeof v!=="boolean")throw Error(path+": expected true or false.");return v;};
function oneOf<T extends string>(v:unknown,values:readonly T[],path:string):T{if(typeof v!=="string"||!values.includes(v as T))throw Error(path+": unsupported value.");return v as T;}
const ids=(v:unknown,path:string,max=40)=>array(v,path,max).map((item,i)=>id(item,path+" "+(i+1)));
function bakugan(v:unknown,path:string):ScenarioBakugan{
 const b=record(v,path);
 return {character:id(b.character,path+" Character"),open:bool(b.open,path+" Open"),...(b.fused!==undefined&&bool(b.fused,path+" Fused")?{fused:true as const}:{}),evo:ids(b.evo,path+" Evo",5),gear:ids(b.gear,path+" Gear",2),
 power:num(b.power,path+" B-Power",-10000,10000),damage:num(b.damage,path+" Damage",-100,100),frost:num(b.frost,path+" FrostStrike",0,100),
 doubleStrike:bool(b.doubleStrike,path+" DoubleStrike"),shadowStrike:bool(b.shadowStrike,path+" ShadowStrike"),
 accuracy:num(b.accuracy,path+" Roll accuracy",0,100),doubleCore:num(b.doubleCore,path+" Double Core",0,100)};
}
function player(v:unknown,path:string):ScenarioPlayer{
 const p=record(v,path),z=record(p.zones,path+" zones");
 const zones=Object.fromEntries(ZONES.map(zone=>[zone,ids(z[zone],path+" "+ZONE_LABELS[zone])])) as ScenarioPlayer["zones"];
 const roster=array(p.bakugan,path+" Bakugan",3).map((b,i)=>bakugan(b,path+" Bakugan "+(i+1)));
 const cores=ids(p.cores,path+" BakuCores",6);
 if(roster.length!==3||new Set(roster.map(b=>b.character)).size!==3||cores.length!==6)throw Error(path+": requires three distinct Bakugan and six BakuCores.");
 const count=ZONES.reduce((n,zone)=>n+zones[zone].length,0)+roster.reduce((n,b)=>n+b.evo.length+b.gear.length,0);
 if(count!==40)throw Error(path+": exactly 40 Main Deck cards required (currently "+count+").");
 const uncharged=array(p.uncharged,path+" uncharged Energy",40).map((n,i)=>num(n,path+" uncharged "+i,0,zones.energy.length-1));
 if(new Set(uncharged).size!==uncharged.length)throw Error(path+": duplicate uncharged Energy index.");
 return {name:str(p.name,path+" name",40),zones,bakugan:roster,cores,energy:num(p.energy,path+" floating Energy",0,100),uncharged,
 selected:p.selected===null?null:num(p.selected,path+" selected Bakugan",0,2),energized:bool(p.energized,path+" Energized")};
}
export function validateScenarioConfig(value:unknown):ScenarioConfig{
 const s=record(value,"Scenario"),p=record(s.players,"Players");
 const players={A:player(p.A,"Player A"),B:player(p.B,"Player B")};
 const phase=oneOf(s.phase,SCENARIO_PHASES,"Phase"),starting=oneOf(s.starting,SEATS,"Starting player"),priority=oneOf(s.priority,SEATS,"Priority");
 const placements=array(s.placements,"Hide Matrix",12).map((v,i):ScenarioPlacement=>{
  const q=record(v,"Core "+(i+1)),holder=q.holder===null?null:record(q.holder,"Core holder");
  return {seat:oneOf(q.seat,SEATS,"Core owner"),core:num(q.core,"Core slot",0,5),cell:id(q.cell,"Core cell"),holder:holder?{seat:oneOf(holder.seat,SEATS,"Holder"),slot:num(holder.slot,"Holder slot",0,2)}:null};
 });
 if(placements.length!==12||new Set(placements.map(p=>p.seat+":"+p.core)).size!==12||new Set(placements.map(p=>p.cell)).size!==12)throw Error("Hide Matrix requires twelve distinct core slots and cells.");
 const batch=array(s.batch,"Batch",8).map((v):ScenarioBatchEntry=>{const b=record(v,"Batch card"),seat=oneOf(b.seat,SEATS,"Batch player");return {seat,handIndex:num(b.handIndex,"Batch hand card",0,players[seat].zones.hand.length-1)};});
 if(new Set(batch.map(b=>b.seat+":"+b.handIndex)).size!==batch.length)throw Error("Batch cannot play the same physical hand card twice.");
 if(batch.length&&!["preRoll","power","endPlay"].includes(phase))throw Error("Batch setup requires a priority window.");
 for(const seat of SEATS){
  const p=players[seat],b=p.selected===null?null:p.bakugan[p.selected];
  if(["draw","energize","endPlay"].includes(phase)&&b)throw Error("Clear selected Bakugan for "+PHASE_LABELS[phase]+".");
  if(["preRoll","target","power"].includes(phase)&&!b)throw Error("Select a Bakugan for both players.");
  if(b&&["selection","preRoll","target"].includes(phase)&&b.open)throw Error("Pre-roll selection must be closed.");
  if(phase==="selection"&&players.A.selected!==null&&players.B.selected!==null)throw Error("With both players selected, use Pre-roll.");
  if(phase==="power"&&!b?.open)throw Error("Power setup requires both selected Bakugan to be open.");
  if(phase==="draw"&&(p.energized||p.energy))throw Error("Draw starts before Energize and with no floating Energy.");
  if(phase==="energize"&&players.A.energized&&players.B.energized)throw Error("Use Selection after both Energize decisions.");
  if(["selection","preRoll","target","power","endPlay"].includes(phase)&&!p.energized)throw Error("Both players must have completed Energize.");
 }
 if(phase==="draw"&&priority!==starting)throw Error("Draw priority must begin with the starting player.");
 if(phase==="selection"&&players[priority].selected!==null)throw Error("Selection priority must belong to a player who has not selected.");
 for(const item of placements)if(item.holder&&!players[item.holder.seat].bakugan[item.holder.slot].open)throw Error("Only an open Bakugan may hold a BakuCore.");
 if(phase==="energize"&&players[priority].energized)throw Error("Energize priority must belong to a player with a pending decision.");
 if(phase==="target"&&placements.every(p=>p.holder))throw Error("Roll targeting requires a free BakuCore.");
 return {name:str(s.name,"Scenario name",80),format:oneOf(s.format,["bo1","bo3"],"Format"),turn:num(s.turn,"Turn",1,100),phase,starting,priority,players,placements,batch};
}
export function scenarioCardCount(p:ScenarioPlayer){return ZONES.reduce((n,z)=>n+p.zones[z].length,0)+p.bakugan.reduce((n,b)=>n+b.evo.length+b.gear.length,0);}
