import type {MatchState} from "../game";
import type {ScenarioConfig,ScenarioPlayer,Seat,ScenarioZone} from "./scenario";
import {SEATS,ZONES} from "./scenario";
const seat=(id:string):Seat=>id==="test-b"?"B":"A";
const pid=(s:Seat)=>"test-"+s.toLowerCase();
/** Convert a standard opening to an editable recipe, never retaining instance IDs. */
export function scenarioFromOpening(match:MatchState,name="Custom match"):ScenarioConfig{
 const players=Object.fromEntries(SEATS.map(s=>{
  const p=match.players.find(p=>p.id===pid(s))!;
  const zones={hand:p.hand,deck:p.deckCards,energy:p.energyZone,discard:p.discard,heroes:p.heroes};
  const item:ScenarioPlayer={name:p.name,zones:Object.fromEntries(ZONES.map(z=>[z,zones[z].map(c=>c.catalogId)])) as ScenarioPlayer["zones"],
   bakugan:p.bakugan.map(b=>({character:b.character.catalogId,open:b.open,...(b.fused?{fused:true as const}:{}),evo:b.evoStack.map(c=>c.catalogId),gear:(b.bakuGear??[]).map(c=>c.catalogId),power:0,damage:0,frost:0,doubleStrike:false,shadowStrike:false,accuracy:b.rollAccuracy,doubleCore:b.doubleCoreChance})),
   cores:p.cores.map(c=>c.catalogId??c.id),energy:p.energy,uncharged:p.energyZone.flatMap((c,i)=>p.unchargedEnergyIds?.includes(c.id)?[i]:[]),selected:null,energized:false};
  return [s,item];
 })) as Record<Seat,ScenarioPlayer>;
 return {name,format:match.format,turn:match.turn,phase:"draw",starting:seat(match.startingPlayer),priority:seat(match.priority),players,
  placements:match.placements.map(p=>({seat:seat(p.playerId),core:match.players.find(x=>x.id===p.playerId)!.cores.findIndex(c=>c.id===p.core.id),cell:p.cell,holder:null})),batch:[]};
}
/** A physical card may occupy exactly one zone. Reordering also preserves Energy orientation. */
export function moveScenarioCard(p:ScenarioPlayer,from:ScenarioZone,index:number,to:ScenarioZone,toIndex?:number):ScenarioPlayer{
 const next=structuredClone(p);const source=next.zones[from];
 if(!Number.isInteger(index)||index<0||index>=source.length)throw Error("Select a card to move.");
 const [card]=source.splice(index,1);
 if(from==="energy")next.uncharged=next.uncharged.filter(i=>i!==index).map(i=>i>index?i-1:i);
 const target=next.zones[to],position=Math.max(0,Math.min(target.length,toIndex??target.length));
 if(to==="energy")next.uncharged=next.uncharged.map(i=>i>=position?i+1:i);
 target.splice(position,0,card);
 if(from==="energy"&&to==="energy"&&p.uncharged.includes(index))next.uncharged.push(position);
 next.uncharged.sort((a,b)=>a-b);
 return next;
}
export function changeScenarioPhase(config:ScenarioConfig,phase:ScenarioConfig["phase"]):ScenarioConfig{
 const next=structuredClone(config);next.phase=phase;next.batch=[];
 for(const s of SEATS){
  const p=next.players[s];p.energized=!["draw","energize"].includes(phase);
  if(phase==="draw")p.energy=0;
  if(["draw","energize","selection","endPlay"].includes(phase))p.selected=null;
  else {
   const candidate=p.bakugan.findIndex(b=>phase==="power"?b.open:!b.open);
   p.selected=candidate<0?0:candidate;
   p.bakugan[p.selected].open=phase==="power";
   if(phase!=="power")for(const core of next.placements)if(core.holder?.seat===s&&core.holder.slot===p.selected)core.holder=null;
  }
 }
 if(phase==="draw"||phase==="energize")next.priority=next.starting;
 return next;
}
