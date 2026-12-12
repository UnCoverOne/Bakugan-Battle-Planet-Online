import test from "node:test";
import assert from "node:assert/strict";
import {createMatch,normalizeMatchState} from "../lib/game";
import {makePlayer,STARTER_DECKS} from "../lib/data";
import {normalizeStoredMatch} from "../lib/local-storage-normalization";
import {createLocalEngineHistoryDraft,isLocalEngineHistoryDraft} from "../lib/local-replay-history";
import {archiveReplayRecording,createReplayRecording} from "../lib/engine/replay-codec";
import {buildReplayFrames} from "../lib/engine/replay-playback";

const fixture=()=>createMatch("ABC123","bo1",STARTER_DECKS.slice(0,2).map((deck,i)=>makePlayer(String(i),"Test",deck)));

test("an older session is refused before normalization can erase temporary effects",()=>{
  const current=fixture();
  assert.equal(normalizeStoredMatch(current)?.id,current.id);
  for(const matchSchema of [undefined,2,4]){
    const stale=Object.assign(structuredClone(current),{matchSchema,powerBoost:300});
    assert.equal(normalizeStoredMatch(stale),null);
    assert.throws(()=>normalizeMatchState(stale),/different game version/);
    assert.equal(stale.powerBoost,300);
  }
});

test("recovery checks both the envelope and the embedded match",()=>{
  const current=fixture();
  const draft=createLocalEngineHistoryDraft(current,"0");
  assert.ok(isLocalEngineHistoryDraft(draft));
  assert.equal(isLocalEngineHistoryDraft({...draft,genesis:{...current,matchSchema:2}}),false);
  assert.equal(isLocalEngineHistoryDraft({...draft,finalState:{...current,matchSchema:2}}),false);
  const archive=archiveReplayRecording(createReplayRecording(current),current);
  assert.throws(()=>buildReplayFrames(Object.assign(structuredClone(archive),{schemaVersion:1})),/different replay version/);
  Reflect.deleteProperty(archive.recording.genesis.state,"matchSchema");
  assert.throws(()=>buildReplayFrames(archive),/different replay version/);
});
