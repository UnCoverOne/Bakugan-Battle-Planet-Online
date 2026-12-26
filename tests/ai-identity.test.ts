import assert from "node:assert/strict";
import test from "node:test";
import {existsSync,readFileSync} from "node:fs";
import {AI_IDENTITY,aiPlayerName,aiIdentityText} from "../lib/ai-identity";
import {createTrainingLobbyState} from "../lib/training-lobby";
import {STARTER_DECKS} from "../lib/data";
import {displayMatchRecord} from "../lib/match-records";
import {buildSeriesResult} from "../lib/series-result-model";
import {replayParticipants} from "../lib/replay-view";
import type {MatchResultRecord} from "../lib/persistence";
import type {ReplayFrame} from "../lib/engine/replay-types";

test("new Training matches retain the bot seat and assigned deck under Cubbo BOT",()=>{
  const state=createTrainingLobbyState("CUBBO1","bo1","player","Player",STARTER_DECKS[0]);
  assert.equal(state.players.find(p=>p.id==="training-bot")?.name,AI_IDENTITY.name);
  assert.equal(AI_IDENTITY.faction,"Haos");
  assert.ok(existsSync("public"+AI_IDENTITY.art));
  const cubbo = JSON.parse(readFileSync("content/cards/cp.json", "utf8")).find((card: {id:string}) => card.id === "cp-5");
  assert.deepEqual([cubbo.number, cubbo.rarity, cubbo.displayName, cubbo.faction, cubbo.type], [5, "Promo", "Cubbo", "Haos", "Character"]);
});
test("legacy display changes are scoped to bot seats and Training records, without mutation",()=>{
  const bot={id:"training-bot",name:"Mira Nova • Training AI"},human={id:"human",name:"Mira Nova"};
  assert.equal(aiPlayerName(bot),"Cubbo BOT");
  assert.equal(aiPlayerName(human),"Mira Nova");
  assert.equal(aiIdentityText(bot.name+" won.",true),"Cubbo BOT won.");
  assert.equal(aiIdentityText(human.name,false),human.name);
  const record={id:"old",mode:"training",opponent:bot.name,result:"Victory",reason:bot.name+" conceded.",score:"1–0",at:"2026-01-01"} satisfies MatchResultRecord;
  assert.equal(displayMatchRecord(record).opponent,"Cubbo BOT");
  assert.equal(displayMatchRecord({...record,mode:"casual"}).opponent,bot.name);
  assert.equal(record.opponent,bot.name);
  const snapshot={id:"old",players:[human,bot],series:{human:1,"training-bot":0},mode:"training"};
  const result=buildSeriesResult(snapshot,human.id);
  assert.equal(result.participants[1].name,"Cubbo BOT");
  assert.equal(result.participants[1].faction,"Haos");
  assert.equal(result.participants[1].score,0);
  assert.equal(snapshot.players[1].name,bot.name);
  const frames=[{state:{...snapshot,phase:"result"}}] as unknown as ReplayFrame[];
  assert.equal(replayParticipants(frames,human.id).second.name,"Cubbo BOT");
  assert.equal(replayParticipants(frames,human.id).first.name,human.name);
  assert.equal(frames[0].state.players[1].name,bot.name);
});
test("shared AI portrait is used in lobby, HUD, results and replay, not an account preset",()=>{
  for(const path of ["components/routes/ManagedLobby.tsx","components/gameplay/MatchHudLayer.tsx","components/routes/ManagedSeriesResult.tsx","components/replay/ReplayTheatre.tsx"])
    assert.match(readFileSync(path,"utf8"),/<AiOpponentAvatar/);
  assert.doesNotMatch(readFileSync("lib/profile-customization.ts","utf8"),/cp-5|Cubbo BOT/);
});
