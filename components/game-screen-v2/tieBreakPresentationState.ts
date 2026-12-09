import type {GameCard,MatchState} from "../../lib/game";
import {manualTieBreakState,playerCanFlipTieBreak,TIE_BREAK_PRESENTATION_MS} from "../../lib/manualTieBreak";

export const TIE_BREAK_MOTION={announcement:150,arrival:400,cost:150,emphasis:200,equalHold:650,victorHold:1500,departure:400,exit:200} as const;
export type TieBreakOwner="opponent"|"player";
export type TieBreakSide={id:string;name:string;owner:TieBreakOwner;reveal?:{card:Pick<GameCard,"id"|"catalogId"|"name"|"displayName"|"art"|"type"|"cost">;cost:number}};
export type TieBreakView={scope:string;key:string;round:number;stat:"B-Power"|"Damage Rating";sides:readonly TieBreakSide[];outcome:"waiting"|"equal"|"resolved";winnerId?:string;resolvedAt?:number};
export type TieBreakBox={left:number;top:number;width:number;height:number};
export type TieBreakPose=TieBreakBox&{rotation:number;flipScale:number;face:boolean};
export const TIE_BREAK_CARD_RATIO=359/500;
const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n));
const unit=(n:number)=>clamp(n,0,1);
const sameScope=(before:MatchState|null|undefined,after:MatchState|null|undefined)=>Boolean(before&&after&&before.id===after.id&&before.gameNumber===after.gameNumber&&before.turn===after.turn);
export function tieBreakAdjacent(before:MatchState|null|undefined,after:MatchState|null|undefined){
  return Boolean(sameScope(before,after)&&before&&after&&after.version===before.version+1);
}
/** The rules retain an internal repetition index; it is never a display round. */
export function tieBreakView(match:MatchState|null|undefined,playerId?:string,previous?:MatchState|null):TieBreakView|null{
  const tie=manualTieBreakState(match);if(!match||!tie)return null;
  const viewer=playerId??match.players[0]?.id;
  const local=match.players.find(p=>p.id===viewer),opponent=match.players.find(p=>p.id!==viewer);
  if(!local||!opponent)return null;
  const prior=manualTieBreakState(previous);
  const equal=Boolean(tieBreakAdjacent(previous,match)&&prior&&tie.status==="waiting"&&tie.lastRound?.tied&&tie.lastRound.round===prior.round&&tie.round===prior.round+1&&!Object.keys(tie.current).length);
  const reveals=equal?tie.lastRound!.reveals:tie.current;
  const outcome=equal?"equal":tie.status==="resolved"?"resolved":"waiting";
  const round=equal?tie.lastRound!.round:tie.round;
  const scope=[match.id,match.gameNumber,match.turn,viewer].join(":");
  // Reveal facts are public, but a full engine card instance is unnecessary.
  const reveal=(id:string):TieBreakSide["reveal"]=>{
    const value=reveals[id];if(!value||value.card.catalogId==="hidden"||!value.card.art||value.card.art.includes("/card-back.png"))return undefined;
    const {id:cardId,catalogId,name,displayName,art,type,cost}=value.card;
    return {card:{id:cardId,catalogId,name,displayName,art,type,cost},cost:value.cost};
  };
  const sides: TieBreakSide[]=[{id:opponent.id,name:opponent.name,owner:"opponent",reveal:reveal(opponent.id)},{id:local.id,name:local.name,owner:"player",reveal:reveal(local.id)}];
  const key=JSON.stringify([scope,round,outcome,tie.winnerId,sides.map(s=>[s.reveal?.card.id,s.reveal?.cost])]);
  return {scope,key,round,stat:tie.decidingStat,sides,outcome,winnerId:tie.winnerId,resolvedAt:tie.resolvedAt};
}
export function tieBreakInterrupted(match:MatchState|null|undefined){
  return Boolean(match&&(match.pendingChoice||match.pendingCoinFlip||match.pendingReroll||match.pendingEffectPlay||match.triggerOrders?.some(request=>!request.orderedIds)));
}
export function tieBreakCanFlip(match:MatchState|null|undefined,playerId?:string){
  return !tieBreakInterrupted(match)&&playerCanFlipTieBreak(match,playerId??match?.players[0]?.id);
}
export function tieBreakPrompt(match:MatchState|null|undefined,playerId?:string,pending=false){
  const tie=manualTieBreakState(match);if(!tie||tieBreakInterrupted(match))return "";
  if(tie.status==="resolved")return "Resolving Tie Break…";
  if(pending)return "Flipping card…";
  const viewer=playerId??match?.players[0]?.id;
  if(viewer&&tie.current[viewer])return "Waiting for opponent.";
  if(tieBreakCanFlip(match,viewer))return tie.lastRound?.tied?"Flip the next card.":"Flip the top card of your Deck.";
  return "Resolving Tie Break…";
}
export function tieBreakCompletion(match:MatchState|null|undefined,playerId?:string){
  const tie=manualTieBreakState(match);if(!match||tie?.status!=="resolved"||!tie.resolvedAt)return null;
  const finisher=tie.secondPasserId==="training-bot"?tie.firstPasserId:tie.secondPasserId;
  if((playerId??match.players[0]?.id)!==finisher)return null;
  return {key:JSON.stringify([match.id,match.gameNumber,match.turn,tie.round,tie.winnerId]),deadline:tie.resolvedAt+TIE_BREAK_PRESENTATION_MS};
}
/** Suppress only the generic flights that the special presentation actually
 * owns. Never suppress ordinary mills or terminal deck-outs without a tie state. */
export function tieBreakMovementOwned(before:MatchState,after:MatchState,ownerId:string,cardId:string){
  if(!tieBreakAdjacent(before,after)||!manualTieBreakState(after)||tieBreakInterrupted(after))return false;
  const view=tieBreakView(after,undefined,before);
  if(!view||!view.sides.some(s=>s.id===ownerId&&s.reveal?.card.id===cardId))return false;
  const old=manualTieBreakState(before);
  return old?.round!==view.round||old?.current[ownerId]?.card.id!==cardId;
}
export function tieBreakComparison(view:TieBreakView){
  const [a,b]=view.sides;
  if(!a?.reveal||!b?.reveal)return "";
  return a.reveal.cost===b.reveal.cost?"=":a.reveal.cost>b.reveal.cost?">":"<";
}
export function tieBreakLayout(board:TieBreakBox,deckWidth:number,viewportWidth:number,scoreboard?:TieBreakBox|null,trackerBottom?:number){
  const padding=8;
  const right=scoreboard&&scoreboard.left>board.left+padding&&scoreboard.left<board.left+board.width&&scoreboard.top<board.top+board.height&&scoreboard.top+scoreboard.height>board.top
    ?Math.min(board.left+board.width,scoreboard.left-8):board.left+board.width;
  const left=board.left+padding,availableWidth=Math.max(1,right-padding-left);
  const center=left+availableWidth/2;
  const headingTop=Math.max(board.top+6,trackerBottom===undefined?board.top+6:trackerBottom+6);
  const headingHeight=clamp(board.height*.14,42,64);
  const headingWidth=Math.min(280,availableWidth);
  const gap=clamp(availableWidth*.07,16,56);
  const costHeight=clamp(board.height*.13,24,64);
  const resultHeight=clamp(board.height*.07,18,30);
  const labelHeight=clamp(board.height*.045,12,22);
  const bottom=board.top+board.height-padding;
  const cardAreaTop=headingTop+headingHeight+labelHeight+6;
  const maxHeight=Math.max(1,bottom-cardAreaTop-costHeight-resultHeight-8);
  const cap=viewportWidth<=760?120:viewportWidth<=1100?140:viewportWidth<1440?160:200;
  const desired=Math.min(cap,Math.max(viewportWidth<=760?120:0,deckWidth*2));
  const width=Math.max(1,Math.min(desired,(availableWidth-gap)/2,maxHeight*TIE_BREAK_CARD_RATIO));
  const height=width/TIE_BREAK_CARD_RATIO;
  const top=cardAreaTop+Math.max(0,(maxHeight-height)/2);
  return {heading:{left:center-headingWidth/2,top:headingTop,width:headingWidth,height:headingHeight},center,gap,costHeight,resultHeight,labelHeight,
    opponent:{left:center-gap/2-width,top,width,height},player:{left:center+gap/2,top,width,height}};
}
export function tieBreakArrivalPose(from:TieBreakBox&{rotation:number},to:TieBreakBox,progress:number):TieBreakPose{
  const p=unit(progress),ease=1-Math.pow(1-p,3);
  return {...interpolate(from,to,ease),rotation:from.rotation*(1-ease),flipScale:Math.max(.025,Math.abs(Math.cos(Math.PI*p))),face:p>=.5};
}
export function tieBreakDeparturePose(from:TieBreakBox,to:TieBreakBox&{rotation:number},progress:number):TieBreakPose{
  const p=unit(progress),ease=p*p*(3-2*p);
  return {...interpolate(from,to,ease),rotation:to.rotation*ease,flipScale:1,face:true};
}
function interpolate(a:TieBreakBox,b:TieBreakBox,t:number):TieBreakBox{
  return {left:a.left+(b.left-a.left)*t,top:a.top+(b.top-a.top)*t,width:a.width+(b.width-a.width)*t,height:a.height+(b.height-a.height)*t};
}
