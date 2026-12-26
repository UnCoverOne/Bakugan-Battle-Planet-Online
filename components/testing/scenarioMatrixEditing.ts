import {CORES} from "../../lib/data-runtime";
import type {MatchState} from "../../lib/game";
import type {TestIntervention} from "../../lib/testing/intervention";
import type {ScenarioConfig,Seat} from "../../lib/testing/scenario";

/** A presentation-only draft using the same physical cell IDs and art as the test battlefield. */
export function scenarioMatrixPreview(match:MatchState,config:ScenarioConfig):MatchState{
 const players=match.players.map((p,i)=>{const seat:Seat=i===0?"A":"B";return {...p,bakugan:p.bakugan.map((b,j)=>({...b,open:config.players[seat].bakugan[j].open})),cores:config.players[seat].cores.map((id,j)=>{const source=CORES.find(c=>c.id===id||(c.catalogId??c.id)===id);if(!source)throw Error("Unknown BakuCore.");return {...source,id:"scenario-core:"+seat+":"+j,catalogId:source.catalogId??source.id};})};});
 return {...match,players,placements:config.placements.map((p,i)=>{const owner=players[p.seat==="A"?0:1],holder=p.holder?players[p.holder.seat==="A"?0:1].bakugan[p.holder.slot].id:undefined;return {playerId:owner.id,core:owner.cores[p.core],cell:p.cell,order:i+1,attachedTo:holder,revealed:true};})};
}
export function editScenarioMatrix(config:ScenarioConfig,preview:MatchState,intervention:TestIntervention):ScenarioConfig{
 const next=structuredClone(config);
 for(const edit of intervention.edits){
  if(edit.type!=="move-core"&&edit.type!=="replace-matrix-core"&&edit.type!=="attach-core")throw Error("Initial scenarios require twelve BakuCores.");
  const physical=preview.placements.find(p=>p.core.id===edit.coreId);
  if(!physical)throw Error("Unknown BakuCore.");
  const index=preview.players.findIndex(p=>p.id===physical.playerId),seat:Seat=index===0?"A":"B",slot=preview.players[index].cores.findIndex(c=>c.id===edit.coreId);
  const target=next.placements.find(p=>p.seat===seat&&p.core===slot);
  if(!target)throw Error("Unknown BakuCore placement.");
  if(edit.type==="move-core"){const other=next.placements.find(p=>p.cell===edit.cell);if(other)other.cell=target.cell;target.cell=edit.cell;}
  else if(edit.type==="replace-matrix-core"){if(!CORES.some(c=>(c.catalogId??c.id)===edit.catalogId||c.id===edit.catalogId))throw Error("Unknown BakuCore.");next.players[seat].cores[slot]=edit.catalogId;}
  else if(edit.bakuganId===null)target.holder=null;
  else{const owner=preview.players.findIndex(p=>p.bakugan.some(b=>b.id===edit.bakuganId&&b.open));if(owner<0)throw Error("Choose an open Bakugan.");target.holder={seat:owner===0?"A":"B",slot:preview.players[owner].bakugan.findIndex(b=>b.id===edit.bakuganId)};}
 }
 return next;
}
