import {cardResourceKey} from "../core/resourceKeys";
import type {GameCard,MatchState} from "../../../../lib/game";
import {tieBreakMovementOwned} from "../../tieBreakPresentationState";
import type {PublicGameEvent} from "../../../../lib/engine/projection";
import {deckEnergyFaceVisible} from "../../../../lib/energyVisibility";
import {energyZoneView} from "../../../../lib/energy";
import {batchEffectIsPublic} from "../../batchPresentationState";

export type CardZone="deck"|"hand"|"energy"|"discard"|"hero"|"evo"|"gear"|"batch";
export type CardAnchor={ownerId:string;zone:CardZone;cardId?:string;slot?:number;effectId?:string;index?:number};
export type CardFace={art:string;type:GameCard["type"]};
export type CardMovement={id:string;resource:string;from:CardAnchor;to:CardAnchor;sourceFace:CardFace|null;destinationFace:CardFace|null;duration:number;delay:number;kind?:"rotation"|"damage-reveal"};
type Location={anchor:CardAnchor;card:GameCard;face:CardFace|null};
const hiddenSlot=(id:string)=>/^hidden-(hand|energy)-\d+$/.test(id);
const physicalKey=(ownerId:string,id:string)=>hiddenSlot(id)?ownerId+":"+id:id;
export const CARD_MOVEMENT_MS={draw:450,energize:400,play:350,discard:300,damage:500,hero:400,evo:450,gear:350,recover:400,recycle:350} as const;
function face(card:GameCard):CardFace|null{
  return card.catalogId==="hidden"||!card.art||/card-missing\.svg|card-back\.png/.test(card.art)?null:{art:card.art,type:card.type};
}
function locations(match:MatchState,viewerId:string,now:number,replay:boolean){
  const result=new Map<string,Location>();
  for(const player of match.players){
    const add=(cards:readonly GameCard[],zone:CardZone,slot?:number)=>{
      cards.forEach((card,index)=>{
        if(!card.id)return;
        // Never use deck identities to reveal art, even in Training or replay.
        const visible=zone==="deck"?false:zone==="hand"?replay||player.id===viewerId||(card.revealedToOpponentsUntil??0)>now:
          zone==="energy"?player.id===viewerId&&deckEnergyFaceVisible(card,now):true;
        result.set(physicalKey(player.id,card.id),{anchor:{ownerId:player.id,zone,cardId:card.id,index,slot},card,face:visible?face(card):null});
      });
    };
    add(player.deckCards,"deck");add(player.hand,"hand");add(player.energyZone,"energy");add(player.discard,"discard");add(player.heroes,"hero");
    player.bakugan.forEach((bakugan,index)=>{add(bakugan.evoStack,"evo",index+1);add(bakugan.bakuGear??[],"gear",index+1);});
  }
  for(const effect of match.batch){
    if(effect.kind!=="card"||!batchEffectIsPublic(effect)||result.has(effect.card.id))continue;
    result.set(effect.card.id,{anchor:{ownerId:effect.controllerId,zone:"batch",cardId:effect.card.id,effectId:effect.id},card:effect.card,face:face(effect.card)});
  }
  return result;
}
function duration(from:CardZone,to:CardZone){
  if(to==="energy")return CARD_MOVEMENT_MS.energize;
  if(to==="batch")return CARD_MOVEMENT_MS.play;
  if(to==="hand")return from==="deck"?CARD_MOVEMENT_MS.draw:CARD_MOVEMENT_MS.recover;
  if(to==="discard")return from==="deck"?CARD_MOVEMENT_MS.damage:CARD_MOVEMENT_MS.discard;
  if(to==="hero")return CARD_MOVEMENT_MS.hero;
  if(to==="evo")return CARD_MOVEMENT_MS.evo;
  if(to==="gear")return CARD_MOVEMENT_MS.gear;
  return CARD_MOVEMENT_MS.recycle;
}
function changed(from:CardAnchor,to:CardAnchor){return from.zone!==to.zone||from.ownerId!==to.ownerId||from.slot!==to.slot;}
function countDeck(player:MatchState["players"][number]){return Number.isFinite(player.deck)?player.deck:player.deckCards.length;}
/** Match the authoritative object identities first. Redacted decks and hands
 * require bounded count-based fallback; never guess a private card identity.
 * Projected engine events can establish an origin absent in a redacted state.
 * No event payload art/name is trusted; faces come only from visible snapshots. */
export function cardMovements(before:MatchState,after:MatchState,viewerId:string,events:readonly PublicGameEvent[]=[],now=Date.now(),replay=false):CardMovement[]{
  if(before.id!==after.id||before.gameNumber!==after.gameNumber||after.version!==before.version+1)return [];
  const previous=locations(before,viewerId,now,replay),current=locations(after,viewerId,now,replay);
  const result:CardMovement[]=[];
  const moved=new Set<string>();
  const deckUsed=new Map<string,number>(),handUsed=new Map<string,number>();
  const add=(from:CardAnchor,to:CardAnchor,sourceFace:CardFace|null,destinationFace:CardFace|null,identity:string)=>{
    const resourceIdentity=physicalKey(to.ownerId,identity);
    if(!changed(from,to)||moved.has(resourceIdentity))return;
    moved.add(resourceIdentity);
    const group=result.filter(item=>item.from.ownerId===from.ownerId&&item.from.zone===from.zone&&item.to.zone===to.zone).length;
    result.push({id:`${after.id}:${after.gameNumber}:${after.version}:${resourceIdentity}`,resource:cardResourceKey(after.id,resourceIdentity),from,to,sourceFace,destinationFace,duration:duration(from.zone,to.zone),delay:Math.min(group,5)*65,...(from.zone==="deck"&&to.zone==="discard"&&before.phase==="damage"&&before.pendingLoser===from.ownerId?{kind:"damage-reveal" as const}:{})});
    if(from.zone==="deck")deckUsed.set(from.ownerId,(deckUsed.get(from.ownerId)??0)+1);
    if(from.zone==="hand")handUsed.set(from.ownerId,(handUsed.get(from.ownerId)??0)+1);
  };
  for(const [id,dest] of current){
    const source=previous.get(id);
    if(source&&!hiddenSlot(source.card.id)&&!hiddenSlot(dest.card.id)&&changed(source.anchor,dest.anchor))add(source.anchor,dest.anchor,source.face,dest.face,dest.card.id);
  }
  const parseZone=(zone:unknown):CardZone|null=>{
    if(typeof zone!=="string")return null;
    const base=zone.split(":")[0];
    return base==="heroes"?"hero":base==="deck"||base==="hand"||base==="energy"||base==="discard"||base==="batch"||base==="evo"||base==="gear"?base:null;
  };
  for(const event of events){
    if(event.gameId!==after.id||event.type!=="CARD_MOVED"||!event.payload)continue;
    const {cardId,ownerId,from,to}=event.payload;
    if(typeof cardId!=="string"||typeof ownerId!=="string"||moved.has(physicalKey(ownerId,cardId)))continue;
    const dest=current.get(physicalKey(ownerId,cardId)),origin=parseZone(from);
    const destinationZone=parseZone(to),prior=before.players.find(p=>p.id===ownerId),next=after.players.find(p=>p.id===ownerId);
    if(!origin||!destinationZone||!prior||!next)continue;
    // A public card returning to a redacted deck or hand loses its physical
    // identity in the destination projection. Its permitted old face may fly
    // to the concealed zone, never to an invented private identity.
    if(!dest){
      const known=previous.get(physicalKey(ownerId,cardId));
      if(!known||known.anchor.zone!==origin||known.anchor.ownerId!==ownerId)continue;
      if(destinationZone==="deck"&&countDeck(next)>countDeck(prior))add(known.anchor,{ownerId,zone:"deck"},known.face,null,cardId);
      else if(destinationZone==="hand"&&next.hand.length>prior.hand.length){
        const assigned=result.filter(move=>move.to.ownerId===ownerId&&move.to.zone==="hand").length;
        if(assigned<next.hand.length-prior.hand.length){const index=prior.hand.length+assigned,slot=next.hand[index];add(known.anchor,{ownerId,zone:"hand",index,cardId:slot?.id},known.face,null,cardId);}
      }
      continue;
    }
    if(dest.anchor.ownerId!==ownerId||destinationZone!==dest.anchor.zone)continue;
    if(origin!=="deck"&&origin!=="hand")continue;
    const index=origin==="hand"?Math.max(0,prior.hand.length-1-(handUsed.get(ownerId)??0)):undefined;
    add({ownerId,zone:origin,index},dest.anchor,null,dest.face,cardId);
  }
  for(const player of after.players){
    const prior=before.players.find(p=>p.id===player.id);if(!prior)continue;
    let deckLoss=Math.max(0,countDeck(prior)-countDeck(player)-(deckUsed.get(player.id)??0));
    let handLoss=Math.max(0,prior.hand.length-player.hand.length-(handUsed.get(player.id)??0));
    const incoming=[...current.values()].filter(loc=>loc.anchor.ownerId===player.id&&!previous.has(physicalKey(loc.anchor.ownerId,loc.card.id))&&!moved.has(physicalKey(loc.anchor.ownerId,loc.card.id)));
    const handGain=Math.max(0,player.hand.length-prior.hand.length);
    // Hand gains reserve their share of the public deck delta before mills.
    const drawCount=Math.min(deckLoss,Math.max(0,handGain-result.filter(m=>m.to.ownerId===player.id&&m.to.zone==="hand").length));
    const draws=drawCount?incoming.filter(loc=>loc.anchor.zone==="hand").slice(-drawCount):[];
    for(let i=0;i<drawCount;i++){
      const target=draws.length>=drawCount?draws[draws.length-drawCount+i]:null;
      const index=player.hand.length-drawCount+i;
      add({ownerId:player.id,zone:"deck"},target?.anchor??{ownerId:player.id,zone:"hand",index},null,target?.face??null,target?.card.id??`hidden-draw:${player.id}:${after.version}:${i}`);
    }
    deckLoss-=drawCount;
    for(const loc of incoming){
      if(moved.has(physicalKey(loc.anchor.ownerId,loc.card.id)))continue;
      if(loc.anchor.zone==="discard"&&deckLoss>0&&handLoss===0){add({ownerId:player.id,zone:"deck"},loc.anchor,null,loc.face,loc.card.id);deckLoss--;}
      else if(handLoss>0&&deckLoss===0&&["energy","batch","discard","hero","evo","gear"].includes(loc.anchor.zone)){
        add({ownerId:player.id,zone:"hand",index:Math.max(0,prior.hand.length-1-(handUsed.get(player.id)??0))},loc.anchor,null,loc.face,loc.card.id);handLoss--;
      }else if(loc.anchor.zone==="energy"&&deckLoss>0&&handLoss===0){
        add({ownerId:player.id,zone:"deck"},loc.anchor,null,loc.face,loc.card.id);deckLoss--;
      }
    }
  }
  for(const player of after.players){
    const prior=before.players.find(candidate=>candidate.id===player.id);if(!prior)continue;
    const was=new Set(energyZoneView(prior,before.turn).unchargedEnergyIds),is=new Set(energyZoneView(player,after.turn).unchargedEnergyIds);
    let recharge=0;
    for(const [index,card] of player.energyZone.entries()){
      // A changed concealed fan cannot identify which physical slot rotated.
      if(hiddenSlot(card.id)&&prior.energyZone.length!==player.energyZone.length)continue;
      if(moved.has(physicalKey(player.id,card.id))||!prior.energyZone.some(candidate=>candidate.id===card.id)||was.has(card.id)===is.has(card.id))continue;
      const anchor:CardAnchor={ownerId:player.id,zone:"energy",cardId:card.id,index};
      const identity=physicalKey(player.id,card.id);
      const visible=player.id===viewerId&&deckEnergyFaceVisible(card,now)?face(card):null;
      result.push({id:`${after.id}:${after.gameNumber}:${after.version}:rotate:${identity}`,resource:cardResourceKey(after.id,identity),from:anchor,to:anchor,sourceFace:visible,destinationFace:visible,kind:"rotation",duration:is.has(card.id)?180:220,delay:is.has(card.id)?0:Math.min(recharge++,5)*35});
    }
  }
  return result.filter(move=>!(move.from.zone==="deck"&&move.to.zone==="discard"&&move.to.cardId&&tieBreakMovementOwned(before,after,move.to.ownerId,move.to.cardId)));
}
