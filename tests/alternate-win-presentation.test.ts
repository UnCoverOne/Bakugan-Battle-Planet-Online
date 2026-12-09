import test from "node:test";
import assert from "node:assert/strict";
import type {MatchState} from "../lib/game";
import {resolveAlternateWin,alternateWinKey,markAlternateWinSettled,alternateWinSettled} from "../components/game-screen-v2/alternateWinPresentation";
const match={id:"alternate-test",gameNumber:1,phase:"result",winner:"a",resultReason:"Dragonoid Maximus alternate win condition",players:[]} as unknown as MatchState;
test("alternate win registry requires authoritative winning result",()=>{
 assert.equal(resolveAlternateWin(match)?.id,"dragonoid-maximus");
 assert.equal(resolveAlternateWin({...match,phase:"power"}),null);
 assert.equal(resolveAlternateWin({...match,resultReason:"Deck depleted"}),null);
 assert.equal(resolveAlternateWin({...match,winner:""}),null);
});
test("missing public card art retains the three requirements and source fallback",()=>{
 const definition=resolveAlternateWin(match)!;
 assert.equal(definition.requirements(match).length,3);
 assert.equal(definition.source(match).art,"/assets/cards/sets/ex/full/ex-2.webp");
});
test("settlement is scoped to the game and condition",()=>{
 const key=alternateWinKey(match);
 markAlternateWinSettled(key);
 assert.equal(alternateWinSettled(key),true);
 assert.equal(alternateWinSettled(alternateWinKey({...match,gameNumber:2})),false);
});
