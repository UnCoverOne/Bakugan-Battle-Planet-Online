import {performance} from "node:perf_hooks";
import {createMatch} from "../lib/game";
import {makePlayer,STARTER_DECKS} from "../lib/data";
import {projectMatchForPlayer} from "../lib/engine/projection";
import {createCompactMatchPatch,applyCompactMatchPatch} from "../lib/match-realtime-protocol";

const before=createMatch("BENCH1","bo1",[
  makePlayer("alice","Alice",STARTER_DECKS[0]),
  makePlayer("bob","Bob",STARTER_DECKS[1]),
]);
const after=structuredClone(before);
after.version++;
after.players[0].energy+=1;
after.priority="bob";
const a=projectMatchForPlayer(before,"alice");
const b=projectMatchForPlayer(after,"alice");
const iterations=200;
let total=0;
for(let i=0;i<iterations;i++){
  const start=performance.now();
  const patch=createCompactMatchPatch(a,b);
  if(!patch)throw Error("Unexpected patch fallback");
  if(!applyCompactMatchPatch(a,a.version,b.version,patch))throw Error("Patch could not be applied");
  total+=performance.now()-start;
}
const patch=createCompactMatchPatch(a,b)!;
const snapshotBytes=Buffer.byteLength(JSON.stringify({type:"state",state:b}));
const patchBytes=Buffer.byteLength(JSON.stringify({type:"patch",baseVersion:a.version,version:b.version,patch}));
console.log(JSON.stringify({scenario:"two-player priority/energy",iterations,patchAndApplyMeanMs:Math.round(total/iterations*1000)/1000,snapshotBytes,patchBytes,wireReductionPercent:Math.round(100*(1-patchBytes/snapshotBytes))},null,2));
