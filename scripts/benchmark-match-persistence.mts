import {performance} from "node:perf_hooks";
import {createMatch} from "../lib/game";
import {makePlayer,STARTER_DECKS} from "../lib/data";

// Isolate only the serialization work before D1 writes. This is intentionally
// not an end-to-end Cloudflare D1 or network benchmark.
const next=createMatch("BENCH1","bo1",[
  makePlayer("alice","Alice",STARTER_DECKS[0]),
  makePlayer("bob","Bob",STARTER_DECKS[1]),
]);
const iterations=300;
const measure=(serializeTwice:boolean)=>{
  let bytes=0;
  const start=performance.now();
  for(let i=0;i<iterations;i++){
    const current=JSON.stringify(next);
    bytes+=current.length;
    if(serializeTwice)bytes+=JSON.stringify(next).length;
    else bytes+=current.length;
  }
  return {elapsedMs:performance.now()-start,bytes};
};
measure(false);measure(true);
const old=measure(true),reused=measure(false);
if(old.bytes!==reused.bytes)throw Error("Serialized snapshot payload changed");
console.log(JSON.stringify({
  scenario:"periodic full-state snapshot serialization",iterations,
  beforeMeanMs:Number((old.elapsedMs/iterations).toFixed(3)),
  reusedMeanMs:Number((reused.elapsedMs/iterations).toFixed(3)),
  payloadChars:old.bytes/iterations,
  note:"Synthetic CPU only; not a production latency or D1 write benchmark",
},null,2));
