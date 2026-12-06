import {alternateWinEffectPending,type MatchState} from "../../lib/game";
import {hasPendingDraws} from "../../lib/drawQueue";
import {canEnergizeCard,handDiscardRequirement,playableHandCards,resolveHudPlayers} from "./matchHudState";

/** A gesture specifies intent, never a new rules command. The source distinguishes
 * a normal Energize Step from an effect-owned choice with the same destination. */
export type HandDropAction =
  | {kind:"play";source:"hand"}
  | {kind:"energize";source:"step"}
  | {kind:"energize";source:"choice";choiceId:string};
export type HandDropKind=HandDropAction["kind"];
export type DragPoint={x:number;y:number};
export type DropRect={left:number;top:number;width:number;height:number};
export type HandDropTarget={action:HandDropAction;rect:DropRect};
export type HandDragIdentity={matchId:string;gameNumber:number;version:number;playerId:string;cardId:string};
export const HAND_DRAG_THRESHOLD_PX=6;
export const HAND_TOUCH_DRAG_THRESHOLD_PX=9;
export const HAND_DRAG_RETURN_MS=150;
export const ENERGY_DROP_TOLERANCE_PX=8;
export const HAND_DROP_LABELS:Record<HandDropKind,string>={play:"Play card",energize:"Energize card"};
export const HAND_DROP_SELECTORS:Record<HandDropKind,string>={
  play:'[data-hide-matrix-region="true"]',
  energize:'[data-zone-kind="energy"][data-zone-owner="player"]',
};

export function handDropActions(match:MatchState|null|undefined,playerId:string|undefined,cardId:string,blocked=false):HandDropAction[]{
  const {player}=resolveHudPlayers(match,playerId);
  if(blocked||!match||!player||!player.hand.some(card=>card.id===cardId)||match.phase==="result"||
    match.pendingCoinFlip||match.pendingReroll||match.triggerOrders.some(request=>!request.orderedIds)||
    hasPendingDraws(match)||alternateWinEffectPending(match))return [];
  // The explicit hand choice uses the same optional Energize workflow as the HUD.
  const requirement=handDiscardRequirement(match,player.id);
  if(match.pendingChoice){
    return requirement?.source==="energize-choice"&&requirement.optionIds.includes(cardId)
      ?[{kind:"energize",source:"choice",choiceId:match.pendingChoice.id}]:[];
  }
  if(requirement)return [];
  if(match.pendingEffectPlay&&match.pendingEffectPlay.controllerId!==player.id)return [];
  const actions:HandDropAction[]=[];
  if(playableHandCards(match,player.id).some(card=>card.id===cardId))actions.push({kind:"play",source:"hand"});
  if(!match.pendingEffectPlay&&canEnergizeCard(match,player.id))actions.push({kind:"energize",source:"step"});
  return actions;
}

export function sameHandDropAction(a:HandDropAction,b:HandDropAction){
  return a.kind===b.kind&&a.source===b.source&&(a.source!=="choice"||b.source==="choice"&&a.choiceId===b.choiceId);
}

export function handDragIdentity(match:MatchState|null|undefined,playerId:string|undefined,cardId:string):HandDragIdentity|null{
  const {player}=resolveHudPlayers(match,playerId);
  return match&&player?.hand.some(card=>card.id===cardId)
    ?{matchId:match.id,gameNumber:match.gameNumber,version:match.version,playerId:player.id,cardId}:null;
}
/** Be conservative across new authoritative publications: an old gesture can
 * never accidentally resolve a later choice, priority window or match. */
export function handDragIdentityIsCurrent(identity:HandDragIdentity,match:MatchState|null|undefined,playerId:string|undefined){
  const current=handDragIdentity(match,playerId,identity.cardId);
  return Boolean(current&&current.matchId===identity.matchId&&current.gameNumber===identity.gameNumber&&
    current.version===identity.version&&current.playerId===identity.playerId);
}

export function dragThresholdReached(start:DragPoint,point:DragPoint,pointerType:string){
  return Math.hypot(point.x-start.x,point.y-start.y)>=(pointerType==="touch"?HAND_TOUCH_DRAG_THRESHOLD_PX:HAND_DRAG_THRESHOLD_PX);
}
export function fitDropRect(rect:DropRect,contentWidth:number,contentHeight:number):DropRect{
  const scale=Math.min(rect.width/contentWidth,rect.height/contentHeight);
  const width=contentWidth*scale,height=contentHeight*scale;
  return {left:rect.left+(rect.width-width)/2,top:rect.top+(rect.height-height)/2,width,height};
}
export function containsDropPoint(rect:DropRect,point:DragPoint,tolerance=0){
  return rect.width>0&&rect.height>0&&point.x>=rect.left-tolerance&&point.x<=rect.left+rect.width+tolerance&&
    point.y>=rect.top-tolerance&&point.y<=rect.top+rect.height+tolerance;
}
/** Exact hits take precedence over forgiving edge hits. Energy wins a genuine
 * overlap, since it is the smaller and more specific physical board zone. */
export function handDropTargetAt(targets:readonly HandDropTarget[],point:DragPoint,board:DropRect):HandDropAction|null{
  if(!containsDropPoint(board,point))return null;
  const energy=targets.find(target=>target.action.kind==="energize"&&containsDropPoint(target.rect,point));
  if(energy)return energy.action;
  const exact=targets.find(target=>containsDropPoint(target.rect,point));
  if(exact)return exact.action;
  return targets.find(target=>target.action.kind==="energize"&&containsDropPoint(target.rect,point,ENERGY_DROP_TOLERANCE_PX))?.action??null;
}
