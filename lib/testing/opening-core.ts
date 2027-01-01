import {withIsolatedTestRules,type IsolatedDefinitions} from "../rules/isolated-definitions";
import {draftCharacter,draftPreset} from "./draft-presets";
import {validateReplayTestCheckpoint,type ReplayTestCheckpoint} from "./replay-checkpoint";
import type {GameCard} from "../game";
import {makePlayer,STARTER_DECKS} from "../data-runtime";
import {legalPlacementCells,type MatchState} from "../game";
import {initializeMatch,reduceMatch} from "../engine/reducer";
import {withDeterministicRuntime} from "../engine/runtime";
import {replayStateHash} from "../engine/replay-state-hash";
import {canonicalJson} from "../engine/commands";
import type {CommandEnvelope,GameCommand} from "../engine/types";
import type {TurnStartMatchState} from "../turnStart";
import type {TestRecipe} from "./session";
import {validateTestRecipeCore} from "./session-validation";
import {createScenarioOpening} from "./scenario-state";

/** Logical time is independent of real time and of any live match deadlines. */
export const TEST_GENESIS_TIME=1700000000000;
export type TestOpening={recipe:TestRecipe;match:MatchState;clock:number;fingerprint:string;commandCount:number};

/** Construct a standard opening entirely through the authoritative reducer.
 * No global overrides, live match stores, network, account records or AI.
 * The worker calls this synchronously; every input is cloned or reconstructed.
 */
export function createTestOpening(input:TestRecipe, checkpoint?:ReplayTestCheckpoint,
  runtime?:{cards:ReadonlyMap<string,GameCard>;definitions:IsolatedDefinitions}):TestOpening{
  const recipe=validateTestRecipeCore(input, (value, catalogue) => {
    if(catalogue&&input.catalogueDrafts&&value===input.catalogueDrafts)return input.catalogueDrafts;
    if (!input.drafts || value !== input.drafts.cards) throw Error("Drafts must be fully validated before opening.");
    return input.drafts.cards;
  });
  if(recipe.replay){
    const source=validateReplayTestCheckpoint(checkpoint,recipe.replay);
    return {recipe,match:structuredClone(source.match),clock:source.clock,fingerprint:source.fingerprint,commandCount:0};
  }
  if(recipe.drafts){
    if (!runtime) throw Error("Draft runtime is required.");
    const {cards,definitions}=runtime;
    return withIsolatedTestRules(recipe.sessionId,definitions,()=>{
      const preset=draftPreset(standardOpening(recipe).match,recipe.drafts!.cards,recipe.drafts!.focus,cards,definitions,recipe.drafts!.activeHero);
      return createScenarioOpening(recipe,{...preset,cards});
    });
  }
  if(recipe.catalogueDrafts?.length&&!runtime)throw Error("Testing catalogue runtime is required.");
  if(!runtime?.cards.size)return recipe.scenario?createScenarioOpening(recipe):standardOpening(recipe);
  return withIsolatedTestRules(recipe.sessionId,runtime.definitions,()=>recipe.scenario
    ?createScenarioOpening(recipe,{scenario:recipe.scenario,cards:runtime.cards,damage:false,fused:new Set()})
    :standardOpening(recipe,runtime.cards));
}

function standardOpening(recipe:TestRecipe,cards:ReadonlyMap<string,GameCard>=new Map()):TestOpening{
  const seed=recipe.seed;
  let clock=TEST_GENESIS_TIME;
  const players=withDeterministicRuntime({now:clock,randomSeed:seed+":players"},()=>[
    makePlayer("test-a","Player A",STARTER_DECKS[0]),
    makePlayer("test-b","Player B",STARTER_DECKS[1]),
  ]);
  if(cards.size){
    const resolve=(card:GameCard)=>{const source=cards.get(card.catalogId);return source?{...structuredClone(source),id:card.id}:card;};
    for(const player of players){
      player.hand=player.hand.map(resolve);player.deckCards=player.deckCards.map(resolve);
      player.bakugan=player.bakugan.map(base=>{
        if(!cards.has(base.character.catalogId)&&!cards.has(base.fusionCharacter?.catalogId??""))return base;
        const draft=draftCharacter(base.character.catalogId,cards);
        if(!draft)throw Error("Unavailable starter Character: "+base.character.catalogId);
        return {...base,...draft,id:base.id,character:resolve(base.character),...(draft.fusionCharacter?{fusionCharacter:{...structuredClone(draft.fusionCharacter),id:base.fusionCharacter?.id??draft.fusionCharacter.id}}:{})};
      });
    }
  }
  let state=initializeMatch("TEST","bo1",structuredClone(players),{
    commandId:"test-create",actorId:players[0].id,issuedAt:clock,randomSeed:seed+":create",requestHash:"test-create"
  }).state;
  let sequence=0;
  function apply(actorId:string,command:GameCommand,notBefore=0){
    const issuedAt=Math.max(clock+1000,notBefore);
    const commandId="test-opening-"+(sequence+1);
    const envelope:CommandEnvelope={commandId,gameId:state.id,actorId,expectedVersion:state.version,issuedAt,
      randomSeed:seed+":"+commandId,requestHash:canonicalJson({actorId,command,issuedAt}),command};
    const result=reduceMatch(state,envelope);
    if(!result.changed||result.faulted)throw new Error("Test opening could not execute "+command.type+".");
    state=result.state;clock=issuedAt;sequence++;
  }
  for(const player of players)apply(player.id,{type:"SET_LOBBY_READY",ready:true});
  apply(players[0].id,{type:"START_MATCH"});
  if(state.phase!=="startingPlayer")throw new Error("Test opening did not enter starting-player selection.");
  apply("system",{type:"BEGIN_CORE_PLACEMENT"},Math.max(clock+10000,Number.isFinite(state.deadline)?state.deadline+1:0));
  if((state as MatchState).phase!=="placement")throw new Error("Test opening did not enter BakuCore placement.");
  const total=players.reduce((sum,player)=>sum+player.cores.length,0);
  if(total!==12)throw new Error("Standard test opening requires twelve BakuCores.");
  for(let i=0;i<total;i++){
    const player=state.players.find(candidate=>candidate.id===state.priority);
    const placed=player?state.placements.filter(item=>item.playerId===player.id).length:0;
    const core=player?.cores[placed],cell=legalPlacementCells(state)[0];
    if(!player||!core||!cell)throw new Error("No legal BakuCore placement for the test opening.");
    apply(player.id,{type:"PLACE_CORE",coreId:core.id,cell});
  }
  if((state as MatchState).phase!=="draw")throw new Error("Test opening did not reach the Draw step.");
  const readyAt=(state as TurnStartMatchState).drawReadyAt??clock;
  // Genesis stops before the first player decision; the timeline owns subsequent commands.
  clock=Math.max(clock,readyAt);
  return {recipe,match:structuredClone(state),clock,fingerprint:replayStateHash(state),commandCount:sequence};
}
