import assert from "node:assert/strict";
import test from "node:test";
import {buildSeriesResult} from "../lib/series-result-model";
import {isCompletedSeriesResult} from "../lib/match-result-navigation";

test("explicit terminal status is independent of game count, winner and format",()=>{
  const base={id:"series",gameNumber:4,phase:"result",winner:"",format:"custom",series:{a:1,b:3}};
  assert.equal(isCompletedSeriesResult(base),false);
  assert.equal(isCompletedSeriesResult({...base,seriesEnd:{outcome:"cancelled"}}),true);
  assert.equal(isCompletedSeriesResult({...base,phase:"lobby",seriesEnd:{outcome:"cancelled"}}),false);
  const result=buildSeriesResult({id:"series",format:"custom",series:base.series,seriesEnd:{outcome:"winner",winnerId:"a",reason:"Forfeit"},players:[{id:"b",name:"B"},{id:"a",name:"A"}],games:[{number:1,outcome:"winner",winnerId:"b"}]},"a");
  assert.equal(result.outcome,"victory");
  assert.deepEqual(result.participants.map(p=>p.score),[1,3]);
  assert.equal(result.games[0].outcome,"defeat");
  assert.equal(result.progression,null);
});
test("zero-game cancellations and arbitrarily long sequences render without invented scores",()=>{
  const cancelled=buildSeriesResult({id:"zero",seriesEnd:{outcome:"cancelled"}},"a");
  assert.equal(cancelled.outcome,"cancelled");assert.deepEqual(cancelled.games,[]);
  const long=buildSeriesResult({id:"long",seriesEnd:{outcome:"draw"},games:Array.from({length:100},(_,i)=>({number:i+1,outcome:"draw" as const}))},"a");
  assert.equal(long.games.length,100);
});
