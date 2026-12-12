import {legalPlacementCells,type Core,type MatchState} from "../../lib/game";
import {legalCoreReturnCells,pendingCoreReturnsForPlayer,type CoreReturnMatchState} from "../../lib/coreReturns";

export type PlacementMode="initial"|"return";
export type PlacementItem={key:string;core:Core;placerId:string;ownerId:string;sourceCell?:string};
export type PlacementView={scope:string;mode:PlacementMode;actorId:string;mine:boolean;items:PlacementItem[];legalCells:string[];remaining:number;placed:number;total:number};
export const CORE_PLACEMENT_TOTAL=12;
export const CORE_PLACEMENT_MOTION={place:300,land:100,release:300,invalidReturn:150,camera:220,progress:180} as const;

export function placementMode(match:MatchState|null|undefined):PlacementMode|null{
  return match?.phase==="placement"?"initial":match?.phase==="retract"?"return":null;
}
export function placementItems(match:MatchState,actorId:string):PlacementItem[]{
  const mode=placementMode(match);
  if(mode==="initial"){
    const player=match.players.find(p=>p.id===actorId);
    if(!player)return [];
    const used=new Set(match.placements.filter(p=>p.playerId===actorId).map(p=>p.core.id));
    return player.cores.filter(core=>!used.has(core.id)).map(core=>({key:core.id,core,placerId:actorId,ownerId:actorId}));
  }
  return mode==="return"?pendingCoreReturnsForPlayer(match,actorId).map(item=>({
    key:item.id,core:item.core,placerId:item.placerId,ownerId:item.ownerId,sourceCell:item.originalCell,
  })):[];
}
export function placementRemaining(match:MatchState,actorId:string){
  if(match.phase==="placement"){
    // Count only public contributions for the other player. Do not inspect
    // their private inventory or attempt to match redacted Core IDs.
    return Math.max(0,CORE_PLACEMENT_TOTAL/2-match.placements.filter(p=>p.playerId===actorId).length);
  }
  return match.phase==="retract"?pendingCoreReturnsForPlayer(match,actorId).length:0;
}
export function placementView(match:MatchState|null|undefined,playerId?:string):PlacementView|null{
  const mode=placementMode(match),actorId=playerId??match?.players[0]?.id;
  if(!mode||!match||!actorId||!match.players.some(p=>p.id===actorId))return null;
  const items=placementItems(match,actorId);
  return {scope:match.id+":"+match.gameNumber+":"+actorId+":"+mode,mode,actorId,
    mine:match.priority===actorId,items,legalCells:mode==="initial"?legalPlacementCells(match):legalCoreReturnCells(match),
    remaining:mode==="initial"?CORE_PLACEMENT_TOTAL-match.placements.length:((match as CoreReturnMatchState).pendingCoreReturns?.length??0),
    placed:match.placements.length,total:CORE_PLACEMENT_TOTAL};
}
export function placementCanSubmit(view:PlacementView|null,itemKey:string,cell:string){
  return Boolean(view?.mine&&view.items.some(item=>item.key===itemKey)&&view.legalCells.includes(cell));
}
/** Opening slots are reconstructed from the six physical local Cores, including
 * previously placed pieces. Returns append newly released instances but never
 * shift surviving slots during a session. */
export function placementSlots(previous:readonly string[],view:PlacementView,match:MatchState):string[]{
  if(view.mode==="initial")return match.players.find(p=>p.id===view.actorId)?.cores.map(core=>core.id)??[];
  const result=[...previous];
  for(const item of view.items)if(!result.includes(item.key))result.push(item.key);
  return result;
}
export function placementPrompt(view:PlacementView,match:MatchState,selected:string,busy:boolean){
  if(busy)return "Placing BakuCore…";
  const name=match.players.find(p=>p.id===match.priority)?.name??"Opponent";
  if(!view.mine)return "Waiting for "+name+" to "+(view.mode==="return"?"return a BakuCore.":"place a BakuCore.");
  if(!selected)return view.mode==="return"?"Select a BakuCore to return.":"Select a BakuCore.";
  if(view.legalCells.length===1)return "Place your BakuCore in the centre.";
  return "Choose a highlighted position.";
}
export function placementSnapshotIsAdjacent(before:MatchState,after:MatchState,mode:"live"|"replay"){
  return before.id===after.id&&before.gameNumber===after.gameNumber&&after.version>before.version&&
    (mode==="replay"||after.version===before.version+1)&&after.phase!=="result";
}
