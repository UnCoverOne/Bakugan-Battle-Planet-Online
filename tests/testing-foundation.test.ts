import test from "node:test";
import assert from "node:assert/strict";
import {CARDS,BAKUGAN,STARTER_DECKS} from "../lib/data";
import {CARDS as RUNTIME_CARDS, BAKUGAN as RUNTIME_BAKUGAN, STARTER_DECKS as RUNTIME_STARTER_DECKS} from "../lib/data-runtime";
import {createTestOpening,TEST_GENESIS_TIME} from "../lib/testing/opening";
import {createTestOpening as createWorkerTestOpening} from "../lib/testing/opening-core";
import {validateTestRecipeCore} from "../lib/testing/session-validation";
import {createTestRecipe,readTestSession,writeTestSession,removeTestSession,testSessionKey,validateTestRecipe,TEST_SESSION_PREFIX,type TestSessionRecord} from "../lib/testing/session";
import {openTestSession,type TestWorkerPort} from "../lib/testing/transport";
import type {TestWorkerRequest,TestWorkerResponse} from "../lib/testing/protocol";
import {emptyTestHistory} from "../lib/testing/history";
const viewFor=(o:ReturnType<typeof createTestOpening>)=>({revision:0,history:emptyTestHistory(),frame:{match:o.match,clock:o.clock,fingerprint:o.fingerprint}});

const recipe=createTestRecipe("12345678-1234-4234-8234-123456789abc","fixed-opening");
const opening=()=>createTestOpening(recipe);
const fakeStorage=()=>{
 const data=new Map<string,string>();
 return {data,getItem:(key:string)=>data.get(key)??null,setItem:(key:string,value:string)=>{data.set(key,value);},removeItem:(key:string)=>{data.delete(key);}};
};
function fakeWorker(response?:(request:TestWorkerRequest,port:TestWorkerPort)=>void){
 let terminated=0;
 const port:TestWorkerPort={onmessage:null,onerror:null,onmessageerror:null,postMessage(request){response?.(request,port);},terminate(){terminated++;}};
 return {port,terminated:()=>terminated};
}
const deliver=(port:TestWorkerPort,data:TestWorkerResponse)=>port.onmessage?.({data} as MessageEvent<TestWorkerResponse>);

test("public data barrel preserves gameplay catalogue singleton identities",()=>{
 assert.strictEqual(CARDS,RUNTIME_CARDS);
 assert.strictEqual(BAKUGAN,RUNTIME_BAKUGAN);
 assert.strictEqual(STARTER_DECKS,RUNTIME_STARTER_DECKS);
});
test("standard opening uses actual legal reducer transitions and deterministic setup",()=>{
 const before=JSON.stringify({cards:CARDS,bakugan:BAKUGAN,decks:STARTER_DECKS});
 const date=Date.now,random=Math.random,uuid=globalThis.crypto?.randomUUID;
 const a=opening(),b=opening();
 assert.equal(a.fingerprint,b.fingerprint);
 assert.deepEqual(a.match,b.match);
 assert.equal(a.match.phase,"draw");
 assert.equal(a.match.turn,1);
 assert.equal(a.match.placements.length,12);
 assert.equal(new Set(a.match.placements.map(core=>core.cell)).size,12);
 assert.equal(a.commandCount,16);
 assert.ok(a.clock>=TEST_GENESIS_TIME);
 assert.deepEqual(a.match.players.map(player=>player.id),["test-a","test-b"]);
 assert.ok(a.match.players.every(player=>player.bakugan.length===3&&player.hand.length===5&&player.deckCards.length+player.hand.length===40));
 assert.equal(JSON.stringify({cards:CARDS,bakugan:BAKUGAN,decks:STARTER_DECKS}),before);
 assert.equal(Date.now,date);assert.equal(Math.random,random);assert.equal(globalThis.crypto?.randomUUID,uuid);
});
test("worker-only standard session path matches the fully validated synchronous opening",()=>{
 const checked=validateTestRecipeCore(recipe,()=>{throw Error("Unexpected draft validation.");});
 assert.deepEqual(checked,validateTestRecipe(recipe));
 assert.deepEqual(createWorkerTestOpening(checked),createTestOpening(recipe));
});
test("different seeds produce independent match snapshots and reset does not inherit mutations",()=>{
 const a=opening(),other=createTestOpening(createTestRecipe(recipe.sessionId,"another-seed"));
 assert.notEqual(a.fingerprint,other.fingerprint);
 const original=JSON.stringify(a.match);
 a.match.players[0].hand.pop();a.match.placements.pop();
 assert.equal(JSON.stringify(opening().match),original);
});
test("recipe validation rejects malformed, stale and arbitrary state inputs",()=>{
 assert.throws(()=>validateTestRecipe({...recipe,schema:0}),/Invalid/);
 assert.throws(()=>validateTestRecipe({...recipe,seed:""}),/Invalid/);
 assert.throws(()=>validateTestRecipe({...recipe,template:"custom"}),/Invalid/);
 assert.throws(()=>validateTestRecipe({...recipe,versions:{...recipe.versions,engineVersion:"old"}}),/different game version/);
 assert.deepEqual(validateTestRecipe({...recipe,match:{players:[]},commands:[{type:"CONCEDE"}]}),recipe);
});
test("storage is account scoped, bounded, and never reads or changes live keys",()=>{
 const store=fakeStorage();
 store.data.set("bbp-active-match-v1","live");store.data.set("bbp-player-id","live-seat");
 const result=opening(),record:TestSessionRecord={recipe,fingerprint:result.fingerprint};
 assert.deepEqual(readTestSession(store,"admin-a"),{kind:"empty"});
 assert.ok(writeTestSession(store,"admin-a",record));
 assert.deepEqual(readTestSession(store,"admin-a"),{kind:"ready",record});
 assert.deepEqual(readTestSession(store,"admin-b"),{kind:"empty"});
 assert.equal(store.data.get("bbp-active-match-v1"),"live");
 assert.equal(store.data.get("bbp-player-id"),"live-seat");
 assert.ok(!store.data.get(testSessionKey("admin-a"))?.includes("deckCards"));
 assert.ok(testSessionKey("a:b").startsWith(TEST_SESSION_PREFIX));
 assert.ok(removeTestSession(store,"admin-a"));
 assert.equal(store.data.size,2);
});
test("invalid or stale recovery is preserved and unavailable storage fails safely",()=>{
 const store=fakeStorage(),key=testSessionKey("admin-a");
 store.data.set(key,"{bad");
 assert.equal(readTestSession(store,"admin-a").kind,"invalid");
 assert.equal(store.data.get(key),"{bad");
 store.data.set(key,"x".repeat(32769));
 assert.equal(readTestSession(store,"admin-a").kind,"invalid");
 const blocked={getItem(){throw Error("blocked");},setItem(){throw Error("blocked");},removeItem(){throw Error("blocked");}};
 assert.equal(readTestSession(blocked,"admin-a").kind,"unavailable");
 assert.equal(writeTestSession(blocked,"admin-a",{recipe,fingerprint:opening().fingerprint}),false);
 assert.equal(removeTestSession(blocked,"admin-a"),false);
});
test("worker transport accepts only the matching response and releases its resources",async()=>{
 const expected=opening();
 const fake=fakeWorker((request,port)=>{
   deliver(port,{type:"error",requestId:"stale",message:"ignored"});
   deliver(port,{type:"opened",requestId:request.requestId,opening:expected,view:viewFor(expected)});
 });
 const result=await openTestSession(()=>fake.port,recipe,new AbortController().signal,100);
 assert.equal(result.opening.fingerprint,expected.fingerprint);
 assert.equal(fake.terminated(),0);result.close();
 assert.equal(fake.terminated(),1);assert.equal(fake.port.onmessage,null);assert.equal(fake.port.onerror,null);assert.equal(fake.port.onmessageerror,null);
});
test("worker rejection, malformed response, construction failure, timeout and cancellation are explicit",async()=>{
 const error=fakeWorker((request,port)=>deliver(port,{type:"error",requestId:request.requestId,message:"engine rejected setup"}));
 await assert.rejects(openTestSession(()=>error.port,recipe,new AbortController().signal,100),/engine rejected/);
 assert.equal(error.terminated(),1);
 const bad=fakeWorker((request,port)=>deliver(port,{type:"opened",requestId:request.requestId,opening:{...opening(),recipe:createTestRecipe(recipe.sessionId,"different")},view:viewFor(opening())}));
 await assert.rejects(openTestSession(()=>bad.port,recipe,new AbortController().signal,100),/Invalid test opening/);
 assert.equal(bad.terminated(),1);
 await assert.rejects(openTestSession(()=>{throw Error("constructor failure");},recipe,new AbortController().signal),/constructor failure/);
 const stalled=fakeWorker();
 await assert.rejects(openTestSession(()=>stalled.port,recipe,new AbortController().signal,5),/did not respond/);
 assert.equal(stalled.terminated(),1);
 const cancelled=fakeWorker(),controller=new AbortController();
 const pending=openTestSession(()=>cancelled.port,recipe,controller.signal,100);
 controller.abort();await assert.rejects(pending,/cancelled/);assert.equal(cancelled.terminated(),1);
 let constructed=false;
 await assert.rejects(openTestSession(()=>{constructed=true;return cancelled.port;},recipe,controller.signal),/cancelled/);
 assert.equal(constructed,false);
});


test("worker decode and execution errors terminate the isolated worker",async()=>{
 const decode=fakeWorker((_request,port)=>port.onmessageerror?.({} as MessageEvent));
 await assert.rejects(openTestSession(()=>decode.port,recipe,new AbortController().signal,100),/could not be decoded/);
 assert.equal(decode.terminated(),1);
 let prevented=false;
 const crash=fakeWorker((_request,port)=>port.onerror?.({message:"worker crashed",preventDefault(){prevented=true;}} as ErrorEvent));
 await assert.rejects(openTestSession(()=>crash.port,recipe,new AbortController().signal,100),/worker crashed/);
 assert.equal(crash.terminated(),1);assert.equal(prevented,true);
});
