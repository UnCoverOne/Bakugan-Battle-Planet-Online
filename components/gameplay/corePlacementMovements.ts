import {corePieceResourceKey} from "./animation/core/resourceKeys";
import type {Core,CoreType,MatchState} from "../../lib/game";
import type {CoreReturnMatchState,PendingCoreReturn} from "../../lib/coreReturns";
import {placementSnapshotIsAdjacent,placementItems} from "./corePlacementState";

export const CORE_BACK_ART:Record<CoreType,string>={
  Fist:"/assets/bakucores/backs/full/fist.png","Flaming Fist":"/assets/bakucores/backs/full/flaming-fist.png",
  Shield:"/assets/bakucores/backs/full/shield.png","Magic Shield":"/assets/bakucores/backs/full/magic-shield.png",Helix:"/assets/bakucores/backs/full/helix.png",
};
export type CorePlacementAnchor={kind:"rail"|"field"|"held"|"player";key:string;actorId:string};
export type CorePlacementMovement={id:string;resource:string;from:CorePlacementAnchor;to:CorePlacementAnchor;sourceArt:string;destinationArt:string;kind:"place"|"release"|"transfer";itemKey?:string;cell?:string};
const returns=(match:MatchState):readonly PendingCoreReturn[]=>(match as CoreReturnMatchState).pendingCoreReturns??[];
const knownFace=(core:Core)=>core.catalogId!=="hidden"&&core.art&&!/(?:\/core-backs\/|\/bakucores\/backs\/)/.test(core.art)?core.art:null;
const anchor=(kind:CorePlacementAnchor["kind"],key:string,actorId:string):CorePlacementAnchor=>({kind,key,actorId});

/** Only authoritative changes create movement. Cell/order identify publicly
 * observed placements even when the projection rekeys concealed instances.
 * A local source is resolved only from the viewer's own placement inventory;
 * an ambiguous or opponent placement starts from a neutral player anchor. */
export function corePlacementMovements(before:MatchState,after:MatchState,viewer:string,mode:"live"|"replay",rolling:readonly string[]=[]):CorePlacementMovement[]{
  if(!placementSnapshotIsAdjacent(before,after,mode))return [];
  const result:CorePlacementMovement[]=[];
  const base=after.id+":"+after.gameNumber+":"+after.version;
  const oldReturns=returns(before),nextReturns=returns(after),nextReturnKeys=new Set(nextReturns.map(item=>item.id));
  const removed=oldReturns.filter(item=>!nextReturnKeys.has(item.id));
  const matched=new Set<string>();
  for(const item of nextReturns){
    if(oldReturns.some(old=>old.id===item.id))continue;
    const source=before.placements.find(p=>p.attachedTo===item.sourceBakuganId&&(p.core.id===item.core.id||p.cell===item.originalCell));
    if(!source)continue;
    const local=item.placerId===viewer,back=CORE_BACK_ART[item.core.type];
    const art=local?knownFace(source.core)??back:back;
    result.push({id:base+":release:"+item.id,resource:corePieceResourceKey(item.core.id),
      from:anchor("held",source.cell,item.placerId),to:anchor(local?"rail":"player",local?item.id:item.placerId,item.placerId),
      sourceArt:art,destinationArt:local?knownFace(item.core)??back:back,kind:"release",itemKey:local?item.id:undefined});
  }
  // Same public cell, different holder. Placement, pending returns and
  // resolved rolls have their own movement owners.
  for(const field of after.placements){
    if(rolling.includes(field.cell))continue;
    const source=before.placements.find(p=>p.cell===field.cell);
    if(!source||source.attachedTo===field.attachedTo||(!source.attachedTo&&!field.attachedTo))continue;
    const back=CORE_BACK_ART[field.core.type];
    const front=knownFace(field.core);
    if(!back||(!front&&field.attachedTo))continue;
    result.push({id:base+":transfer:"+field.cell,kind:"transfer",resource:corePieceResourceKey(field.core.id),
      from:anchor(source.attachedTo?"held":"field",source.cell,source.playerId),
      to:anchor(field.attachedTo?"held":"field",field.cell,field.playerId),
      sourceArt:(source.attachedTo||source.revealed)&&knownFace(source.core)||back,
      destinationArt:(field.attachedTo||field.revealed)&&front||back});
  }
  if(before.phase!=="placement"&&before.phase!=="retract")return result;
  const oldField=new Map(before.placements.filter(p=>!p.attachedTo).map(p=>[p.cell,p.order]));
  for(const field of after.placements.filter(p=>!p.attachedTo)){
    if(oldField.has(field.cell))continue;
    const back=CORE_BACK_ART[field.core.type];
    if(!back)continue;
    let actor=field.playerId,itemKey:string|undefined,physicalId=field.core.id,face:string|null=null,confirmedReturn=false;
    if(before.phase==="placement"){
      if(actor===viewer){
        const source=placementItems(before,viewer).find(item=>item.core.id===field.core.id);
        if(source){itemKey=source.key;face=knownFace(source.core);physicalId=source.core.id;}
      }
    }else{
      const eligible=removed.filter(item=>!matched.has(item.id)&&item.ownerId===field.playerId&&item.core.type===field.core.type);
      const exact=eligible.find(item=>item.core.id===field.core.id);
      // A redacted returned Core may have a cell-based ID, and older
      // snapshots can re-key duplicate physical copies. Only a unique
      // candidate permits a private source association.
      const source=exact??(eligible.length===1?eligible[0]:undefined);
      if(!source)continue;
      matched.add(source.id);actor=source.placerId;physicalId=source.core.id;confirmedReturn=true;
      if(actor===viewer){itemKey=source.id;face=knownFace(source.core);}
    }
    const local=actor===viewer&&Boolean(itemKey);
    result.push({id:base+":place:"+field.cell+":"+field.order,resource:corePieceResourceKey(local||confirmedReturn?physicalId:actor+":"+field.cell+":"+field.order),
      from:anchor(local?"rail":"player",local?itemKey!:actor,actor),to:anchor("field",field.cell,actor),
      sourceArt:local?face??back:back,destinationArt:back,kind:"place",itemKey,cell:field.cell});
  }
  return result;
}
