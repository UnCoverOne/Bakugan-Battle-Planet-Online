import { inspectPriorityResolution } from "../priority-eligibility";
/** Optional execution of verified Testing interventions; loaded only when needed. */
import {BAKUGAN,CARD_BY_ID,CORES} from "../data-runtime";
import {HEX_CELLS,type Core,type GameCard,type MatchState,type PlayerState,type Phase} from "../game";
import {assertStateWithinRuntimeLimits} from "../engine/limits";
import {ensureEngineMetadata} from "../engine/events";
import {draftCharacter} from "./draft-presets";
import {evoCanTarget} from "../evo";
import {setTurnAdjustment} from "../rules/temporary";
import {ensureRulesState} from "../rules/state";
import type {Seat} from "./scenario";
import {normalizeTestIntervention,TEST_PHASES,type TestCardLocation} from "./intervention-validation";
export * from "./intervention-validation";

function playerAt(state:MatchState,s:Seat){return state.players[s==="A"?0:1];}
function cardZones(p:PlayerState){
 const items:{cards:GameCard[];loc:TestCardLocation}[]=[
  {cards:p.hand,loc:{zone:"hand"}},{cards:p.deckCards,loc:{zone:"deck"}},
  {cards:p.energyZone,loc:{zone:"energy"}},{cards:p.discard,loc:{zone:"discard"}},
  {cards:p.heroes,loc:{zone:"heroes"}}
 ];
 p.bakugan.forEach((b,slot)=>{items.push({cards:b.evoStack,loc:{zone:"evo",slot}},{cards:b.bakuGear??[],loc:{zone:"gear",slot}});});
 return items;
}
function ownedCard(p:PlayerState,id:string){
 const found=cardZones(p).flatMap(entry=>entry.cards.map((card,index)=>({...entry,card,index}))).find(entry=>entry.card.id===id);
 if(!found)throw Error("Card instance not in this player's zones: "+id);
 return found;
}
function cardsAt(p:PlayerState,loc:TestCardLocation){
 switch(loc.zone){
  case "hand":return p.hand;case "deck":return p.deckCards;case "discard":return p.discard;
  case "energy":return p.energyZone;case "heroes":return p.heroes;
  case "evo":return p.bakugan[loc.slot!].evoStack;
  case "gear":return p.bakugan[loc.slot!].bakuGear??(p.bakugan[loc.slot!].bakuGear=[]);
 }
}
function validCardDestination(card:GameCard,to:TestCardLocation,player:PlayerState){
 if(card.type==="Character")throw Error("A Character cannot occupy a Main Deck zone.");
 if(to.zone==="heroes"&&!["Hero","Flip Hero"].includes(card.type))throw Error("Only Heroes may occupy the Hero zone.");
 if(to.zone==="evo"&&(card.type!=="Evo"||!evoCanTarget(card,player.bakugan[to.slot!])))throw Error("Incompatible Evolution for this Bakugan.");
 if(to.zone==="gear"&&card.type!=="Baku-Gear")throw Error("Only Baku-Gear may be equipped.");
}
function allPhysical(state:MatchState){
 return state.players.flatMap(p=>cardZones(p).flatMap(x=>x.cards.map(c=>c.id)));
}
function validateState(next:MatchState,before:MatchState){
 if(next.id!==before.id||next.version!==before.version+1||next.players.length!==2
  ||next.players.some((p,i)=>p.id!==before.players[i].id||p.bakugan.length!==before.players[i].bakugan.length))
  throw Error("Intervention must preserve the match and physical identities.");
 if(!TEST_PHASES.includes(next.phase))throw Error("Unsupported game phase.");
 if(!Number.isSafeInteger(next.turn)||next.turn<0||next.turn>100000)throw Error("Invalid turn.");
 if(!next.players.some(p=>p.id===next.priority)||!next.players.some(p=>p.id===next.startingPlayer))throw Error("Priority and starting player must be real players.");
 if(!Number.isSafeInteger(next.deadline)||next.deadline<0||next.deadline>1900000000000)throw Error("Invalid logical deadline.");
 for(const field of ["pendingDamage","placementTurn","informationEpoch","priorityEpoch"] as const){
  if(!Number.isSafeInteger(next[field])||next[field]<0||next[field]>10000000)throw Error("Invalid "+field+".");
 }
 const newIds=allPhysical(next).sort();
 if(new Set(newIds).size!==newIds.length)throw Error("Physical card instance IDs must be unique.");
 const allBakugan=next.players.flatMap(p=>p.bakugan),bakuganIds=new Set(allBakugan.map(b=>b.id));
 for(const p of next.players){
  if(p.energy<0||!Number.isSafeInteger(p.energy)||p.energy>1000)throw Error("Invalid floating Energy.");
  if(p.bakugan.length!==3||p.cores.length<6||p.cores.length>HEX_CELLS.length)throw Error("Invalid testing Bakugan or BakuCore inventory.");
  if(p.deck!==p.deckCards.length)throw Error("Deck count disagrees with physical cards.");
  if(p.unchargedEnergyIds?.some(id=>!p.energyZone.some(c=>c.id===id))||new Set(p.unchargedEnergyIds??[]).size!==(p.unchargedEnergyIds??[]).length)
   throw Error("Uncharged Energy must reference a unique card in the Energy zone.");
  if(p.heroes.some(c=>!["Hero","Flip Hero"].includes(c.type)))throw Error("Hero zone can only contain Heroes.");
  for(const b of p.bakugan){
   if(b.rollAccuracy<0||b.rollAccuracy>100||b.doubleCoreChance<0||b.doubleCoreChance>100)throw Error("Invalid Bakugan rolling probability.");
   if(!Number.isFinite(b.bPower)||!Number.isFinite(b.damage))throw Error("Invalid Bakugan statistics.");
   if(b.evoStack.some(c=>c.type!=="Evo"||!evoCanTarget(c,b)))throw Error("An Evolution is incompatible with its Bakugan.");
   if(b.bakuGear?.some(c=>c.type!=="Baku-Gear"))throw Error("Only Baku-Gear can be equipped.");
  }
 }
 if(Object.values(next.selected).some(id=>id&&!bakuganIds.has(id)))throw Error("Selected Bakugan is missing.");
 if(Object.values(next.targets).some(cell=>cell&&!HEX_CELLS.some(c=>c.id===cell)))throw Error("Unknown target cell.");
 const ownerIds=next.players.flatMap(p=>p.cores.map(c=>c.id));
 const owners=new Set(ownerIds);
 if(owners.size!==ownerIds.length||ownerIds.length>HEX_CELLS.length)throw Error("Invalid testing BakuCore inventory.");
 const cells=new Set<string>(),cores=new Set<string>(),attached=new Map<string,string[]>();
 for(const placement of next.placements){
  if(!next.players.some(p=>p.id===placement.playerId&&p.cores.some(c=>c.id===placement.core.id))||cores.has(placement.core.id)||cells.has(placement.cell)||!HEX_CELLS.some(c=>c.id===placement.cell))
   throw Error("BakuCore placements must refer to distinct existing cores and cells.");
  cores.add(placement.core.id);cells.add(placement.cell);
  if(placement.attachedTo){
   const b=allBakugan.find(b=>b.id===placement.attachedTo);
   if(!b||!b.open)throw Error("Only an open, existing Bakugan can hold a BakuCore.");
   attached.set(b.id,[...(attached.get(b.id)??[]),placement.cell]);
  }
 }
 for(const b of allBakugan){
  const expected=(attached.get(b.id)??[]).sort(),actual=[...b.heldCoreCells].sort();
  if(expected.length!==actual.length||expected.some((x,i)=>x!==actual[i]))throw Error("Bakugan held BakuCores disagree with placements.");
 }
 const ids=new Set([...newIds,...before.batch.map(item=>item.card.id),...allBakugan.map(b=>b.character.id),...allBakugan.map(b=>b.fusionCharacter?.id).filter((v):v is string=>Boolean(v))]);
 for(const effect of next.batch){
  if(!effect||typeof effect.id!=="string"||typeof effect.controllerId!=="string"||!next.players.some(p=>p.id===effect.controllerId)
    ||!effect.card||!ids.has(effect.card.id))throw Error("Batch contains a missing or invalid rule object.");
 }
 if(new Set(next.batch.map(e=>e.id)).size!==next.batch.length)throw Error("Duplicate Batch object IDs.");
 if(next.pendingChoice&&(!next.pendingChoice.schema||!next.pendingChoice.answers))throw Error("Invalid pending choice.");
 for(const request of next.triggerOrders){
  if(!request||typeof request.controllerId!=="string"||!next.players.some(p=>p.id===request.controllerId)
   ||!Array.isArray(request.triggers)||!Array.isArray(request.triggerIds))throw Error("Invalid pending trigger order.");
 }
 const priorIssues=inspectPriorityResolution(before).issues;
 const issues=inspectPriorityResolution(next).issues.filter(issue=>!priorIssues.includes(issue));
 if(issues.length)throw Error(issues.join(" "));
 assertStateWithinRuntimeLimits(next);
}
export function applyTestIntervention(parent:MatchState,input:unknown,cards?:ReadonlyMap<string,GameCard>):MatchState{
 const intervention=normalizeTestIntervention(input);
 const next=structuredClone(parent);
 // IDs are deterministic across history reconstruction; never use randomUUID in a replayed edit.
 let sequence=0;
 const newCardId=()=>{let id:string;do{id=`test-card:${parent.id}:${parent.version+1}:${sequence++}`;}while(allPhysical(next).includes(id));return id;};
 const referenced=(id:string)=>next.batch.some(e=>e.card.id===id);
 const remove=(p:PlayerState,id:string)=>{
  if(referenced(id))throw Error("Cannot remove a card referenced by the pending Batch.");
  const found=ownedCard(p,id);
  found.cards.splice(found.index,1);
  p.unchargedEnergyIds=p.unchargedEnergyIds?.filter(value=>value!==id);
  p.revealedDeckCardIds=p.revealedDeckCardIds?.filter(value=>value!==id);
  if(p.revealedDeckCardId===id)p.revealedDeckCardId=undefined;
  if(p.energyRechargeLocks)delete p.energyRechargeLocks[id];
  p.discardedCardIdsThisTurn=p.discardedCardIdsThisTurn?.filter(value=>value!==id);
 };
 for(const edit of intervention.edits){
  if(edit.type==="set"){
   const target:Record<string,unknown>=edit.scope==="match"?next as unknown as Record<string,unknown>
    :edit.scope==="rules"?ensureRulesState(next) as unknown as Record<string,unknown>
    :edit.scope==="player"?playerAt(next,edit.seat!) as unknown as Record<string,unknown>
    :playerAt(next,edit.seat!).bakugan[edit.slot!] as unknown as Record<string,unknown>;
   const before=target[edit.field];
   if(before!==undefined&&typeof before!==typeof edit.value)throw Error("Field "+edit.field+" requires a "+typeof before+" value.");
   if(edit.field==="phase"&&!TEST_PHASES.includes(edit.value as Phase))throw Error("Unknown phase.");
   if(edit.field==="priority"||edit.field==="startingPlayer"||edit.field==="initialStartingPlayer"){
    if(!next.players.some(p=>p.id===edit.value))throw Error("Choose a real player.");
   }
   if(["energy","rollAccuracy","doubleCoreChance","bPower","damage"].includes(edit.field)&&typeof edit.value!=="number")throw Error("Expected a numeric value.");
   if(["turn","deadline","pendingDamage","informationEpoch","priorityEpoch"].includes(edit.field)&&!Number.isSafeInteger(edit.value))throw Error("Expected an integer.");
   target[edit.field]=structuredClone(edit.value);
   if(edit.field==="phase")next.stepLabel=String(edit.value);
  }else if(edit.type==="move-card"||edit.type==="replace-card"){
   const p=playerAt(next,edit.seat),found=ownedCard(p,edit.cardId);
   if(edit.type==="replace-card"){
    const replacement=cards?.get(edit.catalogId)??CARD_BY_ID.get(edit.catalogId);
    if(!replacement||replacement.type==="Character")throw Error("Unknown Main Deck card.");
    validCardDestination(replacement,found.loc,p);
    const updated={...structuredClone(replacement),id:found.card.id};
    found.cards[found.index]=updated;
   }else{
    validCardDestination(found.card,edit.to,p);
    const destination=cardsAt(p,edit.to);
    const fromEnergy=found.loc.zone==="energy"&&p.unchargedEnergyIds?.includes(found.card.id);
    found.cards.splice(found.index,1);
    const targetIndex=Math.min(edit.index??destination.length,destination.length);
    destination.splice(targetIndex,0,found.card);
    if(found.loc.zone==="energy")p.unchargedEnergyIds=p.unchargedEnergyIds?.filter(id=>id!==found.card.id);
    if(edit.to.zone==="energy"&&fromEnergy)p.unchargedEnergyIds=[...(p.unchargedEnergyIds??[]),found.card.id];
   }
  }else if(edit.type==="add-card"||edit.type==="duplicate-card"){
   const p=playerAt(next,edit.seat);
   const source=edit.type==="add-card"?(cards?.get(edit.catalogId)??CARD_BY_ID.get(edit.catalogId)):ownedCard(p,edit.cardId).card;
   if(!source)throw Error("Unknown catalogue card.");
   const to=edit.type==="add-card"?edit.to:edit.to??ownedCard(p,edit.cardId).loc;
   validCardDestination(source,to,p);
   const destination=cardsAt(p,to);
   const count=edit.quantity??1;
   if(destination.length+count>1000)throw Error("Testing zone cannot exceed 1000 cards.");
   const index=Math.min(edit.index??destination.length,destination.length);
   const added=Array.from({length:count},()=>({...structuredClone(source),id:newCardId()}));
   destination.splice(index,0,...added);
  }else if(edit.type==="remove-card"){
   remove(playerAt(next,edit.seat),edit.cardId);
  }else if(edit.type==="reorder-zone"){
   const p=playerAt(next,edit.seat),cards=cardsAt(p,edit.zone);
   const byId=new Map(cards.map(c=>[c.id,c]));
   if(edit.cardIds.length!==cards.length||new Set(edit.cardIds).size!==cards.length||edit.cardIds.some(id=>!byId.has(id)))throw Error("Zone changed; reopen the editor to reorder.");
   cards.splice(0,cards.length,...edit.cardIds.map(id=>byId.get(id)!));
  }else if(edit.type==="clear-zone"){
   const p=playerAt(next,edit.seat);
   const ids=cardsAt(p,edit.zone).map(c=>c.id);
   for(const id of ids)remove(p,id);
  }else if(edit.type==="replace-bakugan"){
   const p=playerAt(next,edit.seat),old=p.bakugan[edit.slot];
   const character=BAKUGAN.find(b=>b.character.catalogId===edit.catalogId)??draftCharacter(edit.catalogId,cards??new Map());
   if(!character)throw Error("Unknown Bakugan Character.");
   const replacement=structuredClone(character);
   p.bakugan[edit.slot]={...replacement,id:old.id,character:{...replacement.character,id:old.character.id},
    ...(replacement.fusionCharacter?{fusionCharacter:{...replacement.fusionCharacter,id:old.fusionCharacter?.id??old.id+"-fusion"}}:{}),
    open:old.open,heldCoreCells:old.heldCoreCells,evoStack:old.evoStack,bakuGear:old.bakuGear,
    fused:false,rollAccuracy:old.rollAccuracy,doubleCoreChance:old.doubleCoreChance,...(old.openedTurn===undefined?{}:{openedTurn:old.openedTurn})};
  }else if(edit.type==="replace-core"){
   const p=playerAt(next,edit.seat),old=p.cores[edit.slot];
   const source=CORES.find(c=>c.id===edit.catalogId||(c.catalogId??c.id)===edit.catalogId);
   if(!source)throw Error("Unknown BakuCore.");
   if(!old)throw Error("Unknown BakuCore slot.");
   const updated:Core={...structuredClone(source),id:old.id,catalogId:source.catalogId??source.id};
   p.cores[edit.slot]=updated;
   for(const placement of next.placements)if(placement.core.id===old.id)placement.core=updated;
  }else if(edit.type==="replace-matrix-core"){
   const owner=next.players.find(p=>p.cores.some(c=>c.id===edit.coreId));
   const source=CORES.find(c=>c.id===edit.catalogId||(c.catalogId??c.id)===edit.catalogId);
   if(!owner||!source)throw Error("Unknown BakuCore or printing.");
   const updated:Core={...structuredClone(source),id:edit.coreId,catalogId:source.catalogId??source.id};
   owner.cores[owner.cores.findIndex(c=>c.id===edit.coreId)]=updated;
   for(const placement of next.placements)if(placement.core.id===edit.coreId)placement.core=updated;
  }else if(edit.type==="add-core"||edit.type==="duplicate-core"){
   if(["lobby","startingPlayer","placement","retract"].includes(next.phase))throw Error("Finish normal Core placement or return before changing the inventory.");
   if(!HEX_CELLS.some(c=>c.id===edit.cell)||next.placements.some(p=>p.cell===edit.cell))throw Error("Choose an empty Hide Matrix cell.");
   const original=edit.type==="duplicate-core"?next.placements.find(p=>p.core.id===edit.coreId):undefined;
   const owner=edit.type==="add-core"?playerAt(next,edit.seat):next.players.find(p=>p.id===original?.playerId);
   const source=edit.type==="add-core"?CORES.find(c=>c.id===edit.catalogId||(c.catalogId??c.id)===edit.catalogId):original?.core;
   if(!owner||!source)throw Error("Unknown BakuCore.");
   const unused=owner.cores.find(c=>!next.placements.some(p=>p.core.id===c.id));
   let id=unused?.id;
   if(!id){do{id=`test-core:${parent.id}:${parent.version+1}:${sequence++}`;}while(next.players.some(p=>p.cores.some(c=>c.id===id)));}
   const core:Core={...structuredClone(source),id,catalogId:source.catalogId??source.id};
   if(unused)owner.cores[owner.cores.findIndex(c=>c.id===unused.id)]=core;else owner.cores.push(core);
   next.placements.push({playerId:owner.id,core,cell:edit.cell,order:Math.max(0,...next.placements.map(p=>p.order))+1,revealed:true});
  }else if(edit.type==="remove-core"){
   if(["lobby","startingPlayer","placement","retract"].includes(next.phase))throw Error("Finish normal Core placement or return before changing the inventory.");
   const placement=next.placements.find(p=>p.core.id===edit.coreId);
   const owner=next.players.find(p=>p.cores.some(c=>c.id===edit.coreId));
   if(!placement||!owner)throw Error("Unknown placed BakuCore.");
   if(placement.attachedTo)throw Error("Detach the BakuCore before deleting it.");
   if(["target","reroll"].includes(next.phase)&&Object.values(next.targets).includes(placement.cell))throw Error("Clear the active roll target before deleting this BakuCore.");
   next.placements=next.placements.filter(p=>p.core.id!==edit.coreId);
   // Preserve the six physical roster slots required by the next standard game.
   if(owner.cores.length>6)owner.cores=owner.cores.filter(c=>c.id!==edit.coreId);
  }else if(edit.type==="move-core"){
   const placement=next.placements.find(p=>p.core.id===edit.coreId);
   if(!placement||!HEX_CELLS.some(c=>c.id===edit.cell))throw Error("Unknown BakuCore or cell.");
   const other=next.placements.find(p=>p.cell===edit.cell);
   if(other)other.cell=placement.cell;
   placement.cell=edit.cell;
   for(const p of next.players)for(const b of p.bakugan)b.heldCoreCells=[];
   for(const p of next.placements)if(p.attachedTo){
    const b=next.players.flatMap(player=>player.bakugan).find(b=>b.id===p.attachedTo);
    if(b)b.heldCoreCells.push(p.cell);
   }
  }else if(edit.type==="attach-core"){
   const placement=next.placements.find(p=>p.core.id===edit.coreId);
   if(!placement)throw Error("Unknown placed BakuCore.");
   if(edit.bakuganId&&!next.players.some(p=>p.bakugan.some(b=>b.id===edit.bakuganId&&b.open)))throw Error("Select an open Bakugan.");
   placement.attachedTo=edit.bakuganId??undefined;
   if(edit.bakuganId)placement.revealed=true;
   for(const p of next.players)for(const b of p.bakugan)b.heldCoreCells=[];
   for(const p of next.placements)if(p.attachedTo){
    const b=next.players.flatMap(player=>player.bakugan).find(b=>b.id===p.attachedTo);
    if(b)b.heldCoreCells.push(p.cell);
   }
  }else if(edit.type==="adjust"){
   if(!next.players.some(p=>p.bakugan.some(b=>b.id===edit.bakuganId)))throw Error("Unknown Bakugan.");
   setTurnAdjustment(next,edit.bakuganId,edit.stat,edit.amount,"administrator");
  }
 }
 next.players.forEach(p=>{p.deck=p.deckCards.length;});
 next.version=parent.version+1;
 next.informationEpoch=(next.informationEpoch??0)+1;
 next.priorityEpoch=(next.priorityEpoch??0)+1;
 delete next.undoWindow;
 ensureEngineMetadata(next);
 validateState(next,parent);
 if(JSON.stringify(next).length>2_000_000)throw Error("Edited match exceeds the safe test snapshot size.");
 return next;
}

