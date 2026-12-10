import assert from "node:assert/strict";
import {makePlayer,STARTER_DECKS} from "../../lib/data";
import {legalPlacementCells} from "../../lib/game";
import type {TurnStartMatchState} from "../../lib/turnStart";
import {initializeMatch,reduceMatch} from "../../lib/engine/reducer";
import {createReplayRecording,compactReplayCommand} from "../../lib/engine/replay-codec";
import {buildDisplayableReplayArchive} from "../../lib/replay-finalization";
import {buildProjectedReplayBundle,encodeReplayTransport} from "../../lib/engine/replay-playback";
import type {GameCommand,CommandEnvelope} from "../../lib/engine/types";

const alpha=makePlayer("replay-a","Recorded Alpha",STARTER_DECKS[0]),beta=makePlayer("replay-b","Recorded Beta",STARTER_DECKS[1]);
let clock=1900000000000;
let state=initializeMatch("REPLAYVIS","bo1",[alpha,beta],{commandId:"visual-create",actorId:alpha.id,issuedAt:clock,randomSeed:"visual-create",requestHash:"visual-create"}).state;
const recording=createReplayRecording(state);
let sequence=0;
function apply(actorId:string,command:GameCommand,notBefore=0){
  sequence++;
  clock=Math.max(clock+1000,notBefore);
  const envelope:CommandEnvelope={commandId:"visual-"+sequence,gameId:state.id,actorId,expectedVersion:state.version,issuedAt:clock,randomSeed:"visual-"+sequence,requestHash:"visual-"+sequence,command};
  const next=reduceMatch(state,envelope);
  assert.equal(next.changed,true,command.type+" must advance the match");
  recording.commands.push(compactReplayCommand(envelope));
  state=next.state;
}
apply(alpha.id,{type:"SET_LOBBY_READY",ready:true});
apply(beta.id,{type:"SET_LOBBY_READY",ready:true});
apply(alpha.id,{type:"START_MATCH"});
assert.equal(state.phase,"startingPlayer");
apply("system",{type:"BEGIN_CORE_PLACEMENT"},Math.max(clock+10000,Number.isFinite(state.deadline)?state.deadline+1:0));
assert.equal(state.phase,"placement");
for(let i=0;i<12;i++){
  const player=state.players.find(p=>p.id===state.priority)!;
  const core=player.cores[state.placements.filter(p=>p.playerId===player.id).length];
  apply(player.id,{type:"PLACE_CORE",coreId:core.id,cell:legalPlacementCells(state)[0]});
}
assert.equal(state.phase,"draw");
const ready=(state as TurnStartMatchState).drawReadyAt??clock;
for(const player of state.players)apply(player.id,{type:"DRAW_TURN_CARD"},ready+1);
assert.equal(state.phase,"energize");
const handAfterDraw=state.players.find(p=>p.id===beta.id)!.hand.length;
for(const player of state.players)apply(player.id,{type:"ENERGIZE",cardId:player.hand[0].id});
assert.equal(state.phase,"selection");
const handAfterEnergy=state.players.find(p=>p.id===beta.id)!.hand.length;
apply(beta.id,{type:"CONCEDE"});
const archive=buildDisplayableReplayArchive(recording,state,clock+1000);
const bundle=buildProjectedReplayBundle(archive,beta.id);
const drawFrame=bundle.frames.filter(frame=>frame.commandType==="DRAW_TURN_CARD").at(-1)?.index;
const energyFrame=bundle.frames.filter(frame=>frame.commandType==="ENERGIZE").at(-1)?.index;
assert.ok(drawFrame!==undefined&&energyFrame!==undefined&&energyFrame>drawFrame);
console.log(JSON.stringify({id:archive.replayId,bundle:encodeReplayTransport(bundle),drawFrame,energyFrame,handAfterDraw,handAfterEnergy}));
