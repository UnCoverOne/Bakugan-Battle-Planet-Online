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

const zoneBefore=structuredClone(before);
zoneBefore.players[0].discard=structuredClone(zoneBefore.players[0].deckCards.slice(0,25));
const zoneAfter=structuredClone(zoneBefore);
zoneAfter.version++;
zoneAfter.players[0].discard.splice(3,1);
const oldZone=projectMatchForPlayer(zoneBefore,"alice");
const newZone=projectMatchForPlayer(zoneAfter,"alice");
const zonePatch=createCompactMatchPatch(oldZone,newZone);
if(!zonePatch)throw Error("Card-zone patch unexpectedly fell back to snapshot.");
if(!zonePatch.some(op=>op.op==="splice"))throw Error("Contiguous card-zone move did not produce a splice.");
if(JSON.stringify(applyCompactMatchPatch(oldZone,oldZone.version,newZone.version,zonePatch))!==JSON.stringify(newZone))
  throw Error("Card-zone patch did not round-trip.");
const zoneSnapshotBytes=Buffer.byteLength(JSON.stringify({type:"state",state:newZone}));
const zonePatchBytes=Buffer.byteLength(JSON.stringify({type:"patch",baseVersion:oldZone.version,version:newZone.version,patch:zonePatch}));
console.log(JSON.stringify({scenario:"contiguous discard-zone removal",snapshotBytes:zoneSnapshotBytes,patchBytes:zonePatchBytes,
  wireReductionPercent:Math.round(100*(1-zonePatchBytes/zoneSnapshotBytes))},null,2));
