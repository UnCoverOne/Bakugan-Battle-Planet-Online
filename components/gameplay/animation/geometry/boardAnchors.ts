import {combatants} from "../../../../lib/combatants";
import type {CardAnchor} from "../events/cardMovement";
export type MotionRect={left:number;top:number;width:number;height:number;rotation:number};
export type ResolvedAnchor={rect:MotionRect;element:HTMLElement|null};
export type AnchorSnapshot=Map<string,MotionRect>;
const esc=(value:string)=>CSS.escape(value);
export const anchorKey=(anchor:CardAnchor)=>JSON.stringify([anchor.ownerId,anchor.zone,anchor.cardId??null,anchor.slot??null,anchor.effectId??null,anchor.cardId?null:anchor.index??null]);
function rect(element:Element,rotation=0):MotionRect|null{
  const {left,top,width,height}=element.getBoundingClientRect();
  return width>0&&height>0&&[left,top,width,height].every(Number.isFinite)?{left,top,width,height,rotation}:null;
}
type AnchorRoot=Document|HTMLElement;
function find(root:AnchorRoot|null,selector:string){return root?.querySelector<HTMLElement>(selector)??null;}
function idSelector(id:string){return '[data-card-id="'+esc(id)+'"]';}
function fitted(box:MotionRect,rotation:number):MotionRect{
  const width=Math.min(box.width,box.height*5/7),height=width*7/5;
  return {left:box.left+(box.width-width)/2,top:box.top+(box.height-height)/2,width,height,rotation};
}
/** Resolve via existing semantic DOM markers, scoped to the active battlefield.
 * Hands and Batch are portals outside the board, but only one battlefield is mounted. */
export function resolveAnchor(anchor:CardAnchor,viewerId:string,root:AnchorRoot=document):ResolvedAnchor|null{
  const owner=anchor.ownerId===viewerId?"player":"opponent";
  const board=find(root,'[data-gameplay-surface="true"]');
  if(!board)return null;
  let zone:HTMLElement|null=null,element:HTMLElement|null=null;
  const selector=anchor.cardId?idSelector(anchor.cardId):null;
  switch(anchor.zone){
    case "hand":{
      zone=find(root,`[data-zone-kind="hand"][data-zone-owner="${owner}"]`);
      const cards=zone?Array.from(zone.querySelectorAll<HTMLElement>("li")):[];
      element=(selector&&zone?find(zone,selector):null)??((!anchor.cardId||owner==="opponent"&&anchor.cardId.startsWith("hidden-"))&&anchor.index!==undefined?cards[anchor.index]??null:null);
      const surface=element?.querySelector<HTMLElement>("[data-hand-card-surface]")??element?.firstElementChild;
      const bounds=surface?rect(surface):null;
      if(!bounds||!element||!(surface instanceof HTMLElement))return null;
      const rotationOf=(node:HTMLElement)=>{const transform=getComputedStyle(node).transform;if(!transform||transform==="none")return 0;try{const matrix=new DOMMatrixReadOnly(transform);return Math.atan2(matrix.b,matrix.a)*180/Math.PI;}catch{return 0;}};
      const rotation=rotationOf(element)+rotationOf(surface)+(owner==="opponent"&&!element.dataset.cardId?180:0);
      const width=surface.offsetWidth||bounds.width,height=surface.offsetHeight||bounds.height;
      return {rect:{left:bounds.left+(bounds.width-width)/2,top:bounds.top+(bounds.height-height)/2,width,height,rotation},element};
    }
    case "batch":{
      zone=find(root,'[data-batch-presentation="true"]');
      element=zone&&anchor.effectId?find(zone,`[data-rule-object-id="${esc(anchor.effectId)}"]`):null;
      const boardCenter=find(board,'[data-hide-matrix-region="true"]');
      const bounds=element?rect(element):zone?rect(zone):boardCenter?rect(boardCenter):null;
      if(!bounds)return null;
      const sample=find(board,'[data-zone-kind="character-card"]');
      const size=sample?rect(sample):null;
      const width=Math.min(bounds.width,size?.width??bounds.width*.18),height=Math.min(bounds.height,size?.height??width*7/5);
      return {rect:fitted(element?bounds:{...bounds,left:bounds.left+(bounds.width-width)/2,top:bounds.top+(bounds.height-height)/2,width,height},0),element};
    }
    case "evo":
    case "gear":{
      const character=find(board,`[data-zone-id="${owner}-character-card-${anchor.slot}"]`);
      zone=anchor.zone==="gear"?character?.parentElement?.querySelector<HTMLElement>('[data-zone-kind="baku-gear"]')??null:character;
      element=zone&&selector?find(zone,selector):null;
      // Each Evo image is now rendered directly in the permanent board stack.
      // Do not match the zone itself or an unrelated top card.
      break;
    }
    default:{
      const name=anchor.zone==="discard"?"discard-pile":anchor.zone;
      zone=find(board,`[data-zone-id="${owner}-${name}"]`);
      if(anchor.zone==="deck"){element=null;break;}
      element=zone&&selector?find(zone,selector):null;
    }
  }
  if(!zone)return null;
  // Do not conceal a generic zone, only an exact card representation.
  const tapped=anchor.zone==="energy"&&element?.dataset.tapped==="true";
  // Both deck backs and public Hero/discard faces are rendered upright.
  // Match their actual board orientation so a deck reveal does not also spin.
  const uprightFace=anchor.zone==="deck"||anchor.zone==="discard"||anchor.zone==="hero";
  const rotation=owner==="opponent"&&!uprightFace?180:0;
  const bounds=rect(element??zone,rotation+(tapped?90:0));
  if(bounds&&tapped){const centerX=bounds.left+bounds.width/2,centerY=bounds.top+bounds.height/2;const upright=fitted({left:centerX-bounds.height/2,top:centerY-bounds.width/2,width:bounds.height,height:bounds.width,rotation:bounds.rotation},bounds.rotation);return {rect:upright,element};}
  return bounds?{rect:fitted(bounds,bounds.rotation),element}:null;
}
export function lookupOrigin(snapshot:AnchorSnapshot,anchor:CardAnchor){
  return snapshot.get(anchorKey(anchor))??snapshot.get(anchorKey({...anchor,cardId:undefined}))??
    snapshot.get(anchorKey({...anchor,cardId:undefined,index:undefined}));
}
export function rememberAnchor(snapshot:AnchorSnapshot,anchor:CardAnchor,viewerId:string,root:AnchorRoot=document){
  const resolved=resolveAnchor(anchor,viewerId,root);if(resolved)snapshot.set(anchorKey(anchor),resolved.rect);
}
/** Capture every possible physical source before authoritative state removes it.
 * Store only geometry, never artwork or DOM nodes. */
export function captureBoardAnchors(match:import("../../../../lib/game").MatchState,viewerId:string,root:AnchorRoot=document):AnchorSnapshot{
  const snapshot:AnchorSnapshot=new Map();
  for(const player of match.players){
    const ownerId=player.id;
    for(const zone of ["deck","discard","energy","hero"] as const)rememberAnchor(snapshot,{ownerId,zone},viewerId,root);
    for(const [zone,cards] of [["hand",player.hand],["energy",player.energyZone],["discard",player.discard.slice(-1)],["hero",player.heroes]] as const){
      cards.forEach((card,index)=>{rememberAnchor(snapshot,{ownerId,zone,cardId:card.id,index},viewerId,root);
        if(zone==="hand")rememberAnchor(snapshot,{ownerId,zone,index},viewerId,root);});
    }
    combatants(player).forEach((bakugan,index)=>{
      for(const [zone,cards] of [["evo",bakugan.evoStack],["gear",bakugan.bakuGear??[]]] as const)
        cards.forEach((card,i)=>rememberAnchor(snapshot,{ownerId,zone,cardId:card.id,index:i,slot:index+1},viewerId));
    });
  }
  for(const effect of match.batch)if(effect.kind==="card")rememberAnchor(snapshot,{ownerId:effect.controllerId,zone:"batch",cardId:effect.card.id,effectId:effect.id},viewerId,root);
  return snapshot;
}
