import type {GameCard,MatchState} from "../../../../lib/game";
import type {PublicGameEvent} from "../../../../lib/engine/projection";
import {deckEnergyFaceVisible} from "../../../../lib/energyVisibility";
import {energyZoneView} from "../../../../lib/energy";
import {batchEffectIsPublic} from "../../batchPresentationState";

export type CardZone="deck"|"hand"|"energy"|"discard"|"hero"|"evo"|"gear"|"batch";
export type CardAnchor={ownerId:string;zone:CardZone;cardId?:string;slot?:number;effectId?:string;index?:number};
export type CardFace={art:string;type:GameCard["type"]};
export type CardMovement={id:string;resource:string;from:CardAnchor;to:CardAnchor;sourceFace:CardFace|null;destinationFace:CardFace|null;duration:number;delay:number;kind?:"rotation"};
type Location={anchor:CardAnchor;card:GameCard;face:CardFace|null};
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
        result.set(card.id,{anchor:{ownerId:player.id,zone,cardId:card.id,index,slot},card,face:visible?face(card):null});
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
    if(!changed(from,to)||moved.has(identity))return;
    moved.add(identity);
    const group=result.filter(item=>item.from.ownerId===from.ownerId&&item.from.zone===from.zone&&item.to.zone===to.zone).length;
    const resourceIdentity=identity.startsWith("hidden-")?`${from.ownerId}:${identity}`:identity;
    result.push({id:`${after.id}:${after.gameNumber}:${after.version}:${resourceIdentity}`,resource:`${after.id}:${resourceIdentity}`,from,to,sourceFace,destinationFace,duration:duration(from.zone,to.zone),delay:Math.min(group,5)*65});
    if(from.zone==="deck")deckUsed.set(from.ownerId,(deckUsed.get(from.ownerId)??0)+1);
    if(from.zone==="hand")handUsed.set(from.ownerId,(handUsed.get(from.ownerId)??0)+1);
  };
  for(const [id,dest] of current){
    const source=previous.get(id);
    if(source&&source.card.catalogId!=="hidden"&&dest.card.catalogId!=="hidden"&&changed(source.anchor,dest.anchor))add(source.anchor,dest.anchor,source.face,dest.face,id);
  }
  const parseZone=(zone:unknown):CardZone|null=>{
    if(typeof zone!=="string")return null;
    const base=zone.split(":")[0];
    return base==="heroes"?"hero":base==="deck"||base==="hand"||base==="energy"||base==="discard"||base==="batch"||base==="evo"||base==="gear"?base:null;
  };
  for(const event of events){
    if(event.gameId!==after.id||event.type!=="CARD_MOVED"||!event.payload)continue;
    const {cardId,ownerId,from,to}=event.payload;
    if(typeof cardId!=="string"||typeof ownerId!=="string"||moved.has(cardId))continue;
    const dest=current.get(cardId),origin=parseZone(from);
    if(!dest||!origin||dest.anchor.ownerId!==ownerId||parseZone(to)!==dest.anchor.zone)continue;
    if(origin!=="deck"&&origin!=="hand")continue;
    const prior=before.players.find(p=>p.id===ownerId);
    if(!prior)continue;
    const index=origin==="hand"?Math.max(0,prior.hand.length-1-(handUsed.get(ownerId)??0)):undefined;
    add({ownerId,zone:origin,index},dest.anchor,null,dest.face,cardId);
  }
  for(const player of after.players){
    const prior=before.players.find(p=>p.id===player.id);if(!prior)continue;
    let deckLoss=Math.max(0,countDeck(prior)-countDeck(player)-(deckUsed.get(player.id)??0));
    let handLoss=Math.max(0,prior.hand.length-player.hand.length-(handUsed.get(player.id)??0));
    const incoming=[...current.values()].filter(loc=>loc.anchor.ownerId===player.id&&!previous.has(loc.card.id)&&!moved.has(loc.card.id));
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
      if(moved.has(loc.card.id))continue;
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
      if(moved.has(card.id)||!prior.energyZone.some(candidate=>candidate.id===card.id)||was.has(card.id)===is.has(card.id))continue;
      const anchor:CardAnchor={ownerId:player.id,zone:"energy",cardId:card.id,index};
      const identity=card.id.startsWith("hidden-")?player.id+":"+card.id:card.id;
      const visible=player.id===viewerId&&deckEnergyFaceVisible(card,now)?face(card):null;
      result.push({id:`${after.id}:${after.gameNumber}:${after.version}:rotate:${identity}`,resource:`${after.id}:${identity}`,from:anchor,to:anchor,sourceFace:visible,destinationFace:visible,kind:"rotation",duration:is.has(card.id)?180:220,delay:is.has(card.id)?0:Math.min(recharge++,5)*35});
    }
  }
  return result;
}
