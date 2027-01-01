import { setTurnAdjustment } from "../rules/temporary";
import {draftCharacter} from "./draft-presets";
import {CARD_BY_ID,CORES} from "../data";
import {HEX_CELLS,CENTER_CELL,legalPlacementCells,type GameCard,type PlayerState,type Bakugan,type Core} from "../game";
import {initializeMatch,reduceMatch} from "../engine/reducer";
import {ensureEngineMetadata} from "../engine/events";
import {canonicalJson} from "../engine/commands";
import {replayStateHash} from "../engine/replay-state-hash";
import {assertStateWithinRuntimeLimits} from "../engine/limits";
import {normalizeEnergyCardState} from "../rules/costs";
import {turnDrawCounts} from "../rules/turn-draw";
import {evoCanTarget} from "../evo";
import {ruleDefinitionForCard} from "../rules/catalogue";
import type {GameCommand} from "../engine/types";
import {SEATS,PHASE_LABELS,validateScenarioConfig,type Seat,type ScenarioPlayer,type ScenarioConfig} from "./scenario";
import type {TestRecipe} from "./session";
import type {TestOpening} from "./opening";
const pid=(s:Seat)=>"test-"+s.toLowerCase();
const logicalTime=1700000000000;
const canonicalCore=new Map(CORES.flatMap(c=>[[c.id,c] as const,[c.catalogId??c.id,c] as const]));
function physicalCard(catalogId:string,instanceId:string,cards:ReadonlyMap<string,GameCard>):GameCard{
 const c=cards.get(catalogId)??CARD_BY_ID.get(catalogId);if(!c||c.type==="Character")throw Error("Unknown or invalid Main Deck card: "+catalogId);
 return {...structuredClone(c),id:instanceId};
}
function buildPlayer(seat:Seat,input:ScenarioPlayer,turn:number,cards:ReadonlyMap<string,GameCard>,fused:ReadonlySet<string>):PlayerState{
 const owner=pid(seat);let i=0;
 const card=(id:string)=>physicalCard(id,owner+"-scenario-card-"+(++i),cards);
 const bakugan:Bakugan[]=input.bakugan.map((b,index)=>{
  const base=draftCharacter(b.character,cards);
  if(!base)throw Error("Unknown Character: "+b.character);
  const instance:Bakugan={...structuredClone(base),id:owner+"-bakugan-"+index,character:{...structuredClone(base.character),id:owner+"-character-"+index},
   fused:Boolean(b.fused||fused.has(b.character)),open:b.open,heldCoreCells:[],evoStack:[],bakuGear:[],rollAccuracy:b.accuracy,doubleCoreChance:b.doubleCore,...(b.open?{openedTurn:turn}:{})};
  if(instance.fusionCharacter)instance.fusionCharacter.id=owner+"-fusion-"+index;
  for(const id of b.evo){const evo=card(id);if(!evoCanTarget(evo,instance))throw Error(evo.name+" cannot evolve "+instance.name+".");instance.evoStack.push({...evo,playedTurn:turn});}
  for(const id of b.gear){const gear=card(id);if(gear.type!=="Baku-Gear")throw Error(gear.name+" is not Baku-Gear.");instance.bakuGear!.push({...gear,playedTurn:turn});}
  return instance;
 });
 const cores:Core[]=input.cores.map((id,index)=>{const c=canonicalCore.get(id);if(!c)throw Error("Unknown BakuCore: "+id);return {...structuredClone(c),catalogId:c.catalogId??c.id,id:owner+"-core-"+index};});
 const deckCards=input.zones.deck.map(card),hand=input.zones.hand.map(card),discard=input.zones.discard.map(card),energyZone=input.zones.energy.map(card);
 const heroes=input.zones.heroes.map(id=>{const h=card(id);if(h.type!=="Hero"&&h.type!=="Flip Hero")throw Error(h.name+" is not a Hero.");return {...h,playedTurn:turn};});
 const player:PlayerState={id:owner,name:input.name,bakugan,cores,deck:deckCards.length,deckCards,hand,discard,energyZone,heroes,energy:input.energy,
  unchargedEnergyIds:input.uncharged.map(index=>energyZone[index].id),ready:true,connected:true,lastSeen:logicalTime,energizedThisTurn:input.energized,cardsPlayedThisTurn:0,factionsPlayedThisTurn:[]};
 normalizeEnergyCardState(player,turn);return player;
}
/** Authored checkpoints intentionally bypass historical deck-building and play
 * events, but never execute arbitrary supplied rules or fabricate card objects.
 * Actual pending Batch cards are announced by the authoritative reducer. */
export function createScenarioOpening(recipe:TestRecipe, preset?:{
 scenario:ScenarioConfig;cards:ReadonlyMap<string,GameCard>;damage:boolean;fused:ReadonlySet<string>;
}):TestOpening{
 const config=validateScenarioConfig(preset?.scenario??recipe.scenario);
 const cards=preset?.cards??new Map<string,GameCard>(),fused=preset?.fused??new Set<string>();
 let clock=logicalTime;
 const players=SEATS.map(s=>buildPlayer(s,config.players[s],config.turn,cards,fused));
 let state=initializeMatch("TEST",config.format,players,{commandId:"scenario-genesis",actorId:players[0].id,issuedAt:clock,randomSeed:recipe.seed+":scenario",requestHash:"scenario-genesis",
 configureInitialState:match=>{
  match.turn=config.turn;match.phase=config.phase;match.stepLabel=PHASE_LABELS[config.phase];match.startingPlayer=pid(config.starting);match.initialStartingPlayer=match.startingPlayer;match.priority=pid(config.priority);match.deadline=clock+35000;match.startingPlayerRevealedAt=0;match.gameStartEventedGame=match.gameNumber;
  // Validate original Hide Matrix geometry in placement order, then attach.
  for(const spec of config.placements){
   if(!HEX_CELLS.some(c=>c.id===spec.cell)||!legalPlacementCells(match).includes(spec.cell))throw Error("Hide Matrix must start at "+CENTER_CELL+" and remain connected: "+spec.cell+".");
   const p=players.find(p=>p.id===pid(spec.seat))!,core=p.cores[spec.core];
   match.placements.push({playerId:p.id,core,cell:spec.cell,order:match.placements.length+1});
  }
  match.placementTurn=12;
  for(const [index,spec] of config.placements.entries())if(spec.holder){
   const b=players.find(p=>p.id===pid(spec.holder!.seat))!.bakugan[spec.holder.slot];
   match.placements[index].attachedTo=b.id;match.placements[index].revealed=true;b.heldCoreCells.push(spec.cell);
  }
  for(const s of SEATS){
   const p=players.find(p=>p.id===pid(s))!,input=config.players[s];
   if(input.selected!==null)match.selected[p.id]=p.bakugan[input.selected].id;
   for(let i=0;i<3;i++){const b=p.bakugan[i],spec=input.bakugan[i];
    if(spec.power)setTurnAdjustment(match,b.id,"power",spec.power);
    if(spec.damage)setTurnAdjustment(match,b.id,"damage",spec.damage);
    if(spec.frost)setTurnAdjustment(match,b.id,"FrostStrike",spec.frost);
    if(spec.doubleStrike)setTurnAdjustment(match,b.id,"DoubleStrike",1);
    if(spec.shadowStrike)setTurnAdjustment(match,b.id,"ShadowStrike",1);
   }
  }
  match.drawPreparedTurn=match.turn;match.drawReadyAt=clock;match.drawDeadline=match.deadline;
  match.drawRemainingByPlayer=config.phase==="draw"?turnDrawCounts(match):Object.fromEntries(players.map(p=>[p.id,0]));
  match.drawnPlayerIds=config.phase==="draw"?[]:players.map(p=>p.id);
  if(preset?.damage){
   const attacker=players[1].bakugan[config.players.B.selected!];
   match.phase="damage";match.stepLabel="Damage Step • Draft Flip";
   match.brawlWinner=players[1].id;match.pendingLoser=players[0].id;
   match.pendingDamage=3;match.damageOrigin=attacker.id;match.damageFaction=attacker.faction;
  }
  match.log=[{id:"scenario-genesis",kind:"system",at:clock,message:"Authored test checkpoint: "+config.name,turn:match.turn,phase:match.phase}];
  return match;
 }}).state;
 const pending=config.batch.map(b=>({actor:pid(b.seat),id:state.players.find(p=>p.id===pid(b.seat))!.hand[b.handIndex].id}));
 let sequence=0;
 function apply(actorId:string,command:GameCommand){
  clock+=1000;const commandId="scenario-command-"+(++sequence);
  const result=reduceMatch(state,{actorId,command,commandId,gameId:state.id,expectedVersion:state.version,issuedAt:clock,randomSeed:recipe.seed+":"+commandId,requestHash:canonicalJson({actorId,command})});
  if(!result.changed||result.faulted)throw Error("Batch setup rejected: "+command.type);
  state=result.state;
 }
 for(const entry of pending){
  const card=state.players.find(p=>p.id===entry.actor)?.hand.find(c=>c.id===entry.id);
  if(!card||card.type!=="Action")throw Error("Only Action cards in hand can be queued.");
  const definition=ruleDefinitionForCard(card);
  if(definition.play.choices.some(c=>c.timing==="announce"||c.timing==="pay"))throw Error(card.name+" requires an announce/payment choice; configure it during interactive testing.");
  if(state.priority!==entry.actor)apply(state.priority,{type:"PASS_PRIORITY"});
  const phase=state.phase;
  apply(entry.actor,{type:"PLAY_CARD",cardId:entry.id,choices:{}});
  if(state.phase!==phase||state.pendingChoice||state.pendingCoinFlip||state.triggerOrders.some(t=>!t.orderedIds)||!state.batch.some(b=>b.card.id===entry.id))throw Error(card.name+" requires an interactive decision before it can enter the Batch.");
 }
 delete state.undoWindow;
 assertStateWithinRuntimeLimits(state);ensureEngineMetadata(state);
 return {recipe,match:structuredClone(state),clock,fingerprint:replayStateHash(state),commandCount:sequence};
}
