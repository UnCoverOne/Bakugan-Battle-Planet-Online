import assert from "node:assert/strict";
import test from "node:test";
import {createMatch, type MatchState} from "../lib/game";
import {makePlayer,STARTER_DECKS} from "../lib/data";
import {recoverCommittedPublication} from "../lib/match-publication-recovery";

function fixture(){
  const before=createMatch("ABCDEF","bo1",[
    makePlayer("alice","Alice",STARTER_DECKS[0]),
    makePlayer("bob","Bob",STARTER_DECKS[1]),
  ]);
  const after=structuredClone(before);
  after.version=before.version+1;
  after.players[0].energy+=1;
  const values=new Map<string,unknown>([["snapshot",before],["publishedVersion",before.version]]);
  const storage={
    async get<T>(key:string){return values.get(key) as T|undefined;},
  };
  let reads=0;
  let rowJson=JSON.stringify(after);
  const database={
    prepare(sql:string){
      assert.match(sql,/SELECT state_json FROM matches/);
      return {
        bind(code:string){
          assert.equal(code,"ABCDEF");
          return {async first<T>(){
            reads+=1;
            return {state_json:rowJson} as T;
          }};
        },
      };
    },
  } as unknown as D1Database;
  const published:number[]=[];
  const publish=async (state:MatchState)=>{
    published.push(state.version);
    values.set("snapshot",state);
    values.set("publishedVersion",state.version);
  };
  return {before,after,values,storage,database,published,publish,get reads(){return reads;},setRow(json:string){rowJson=json;}};
}

test("duplicate retry republishes committed D1 version after lost coordinator state",async()=>{
  const f=fixture();
  assert.equal(await recoverCommittedPublication(f.database,f.storage,"ABCDEF",f.after.version,f.publish),true);
  assert.deepEqual(f.published,[f.after.version]);
  assert.equal(f.reads,1);
  assert.equal(await recoverCommittedPublication(f.database,f.storage,"ABCDEF",f.after.version,f.publish),false);
  assert.equal(f.reads,1,"healthy duplicate should not read D1 again");
});

test("incomplete broadcast is replayed even if the cached snapshot was already advanced",async()=>{
  const f=fixture();
  f.values.set("snapshot",f.after);
  assert.equal(await recoverCommittedPublication(f.database,f.storage,"ABCDEF",f.after.version,f.publish),true);
  assert.deepEqual(f.published,[f.after.version]);
  assert.equal(f.reads,0,"cached committed state suffices when only publish marker is stale");
});

test("failed publication is retried rather than being marked delivered",async()=>{
  const f=fixture();
  let attempts=0;
  const flaky=async(state:MatchState)=>{
    attempts++;
    if(attempts===1)throw Error("transport interrupted");
    await f.publish(state);
  };
  await assert.rejects(recoverCommittedPublication(f.database,f.storage,"ABCDEF",f.after.version,flaky),/transport interrupted/);
  assert.equal(f.values.get("publishedVersion"),f.before.version);
  assert.equal(await recoverCommittedPublication(f.database,f.storage,"ABCDEF",f.after.version,flaky),true);
  assert.equal(attempts,2);
  assert.deepEqual(f.published,[f.after.version]);
});

test("invalid or uncommitted versions never produce an unverified broadcast",async()=>{
  const f=fixture();
  assert.equal(await recoverCommittedPublication(f.database,f.storage,"ABCDEF",Number.NaN,f.publish),false);
  assert.equal(await recoverCommittedPublication(f.database,f.storage,"ABCDEF",-1,f.publish),false);
  assert.equal(await recoverCommittedPublication(f.database,f.storage,"ABCDEF",f.after.version+1,f.publish),false);
  assert.equal(f.published.length,0);
  assert.equal(f.reads,1);
  f.setRow(JSON.stringify({...f.after,code:"WRONG1",version:f.after.version+1}));
  assert.equal(await recoverCommittedPublication(f.database,f.storage,"ABCDEF",f.after.version+1,f.publish),false);
});
