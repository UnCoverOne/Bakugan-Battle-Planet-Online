import assert from "node:assert/strict";
import test from "node:test";
import {existsSync,readFileSync} from "node:fs";
import type {MatchResultRecord} from "../lib/persistence";
import type {ReplayFrame} from "../lib/engine/replay-types";
import {displayMatchRecord,matchRecordsHref,parseRecordMode,recentMatchRecords,recordDate,recordDuration,recordMode,recordOutcome,recordTone,replayAvailability,visibleMatchRecords,canOpenRecording} from "../lib/match-records";
import {replayParticipants} from "../lib/replay-view";

const make=(id:string,day:number,mode:MatchResultRecord["mode"]="casual"):MatchResultRecord=>({
  id,result:"Victor",opponent:"Alpha",score:"2–1",reason:"Match complete",at:new Date(Date.UTC(2026,10,day)).toISOString(),mode,format:"bo3",replayId:id,replayStorage:"server",replayAvailable:true
});
test("visible records are deduplicated and capped before mode filtering, always newest first",()=>{
  const all=Array.from({length:15},(_,i)=>make("record-"+i,i+1,i<5?"ranked":i===14?"online":"training"));
  const retained=recentMatchRecords([all[14],...all],10);
  assert.equal(retained.length,10);
  assert.deepEqual(retained.map(r=>r.id),Array.from({length:10},(_,i)=>"record-"+(14-i)));
  assert.equal(visibleMatchRecords(retained,"Ranked").length,0);
  assert.equal(visibleMatchRecords(retained,"Casual").length,1);
  assert.equal(visibleMatchRecords(retained,"Training").length,9);
  assert.equal(all.length,15);
});
test("match mode and result labels handle old and unknown values",()=>{
  assert.equal(parseRecordMode("ranked"),"Ranked");
  assert.equal(parseRecordMode("nonsense"),"All");
  assert.equal(recordMode({mode:"online"}),"Casual");
  assert.equal(recordMode({}),"Unknown");
  assert.equal(recordOutcome("Victor"),"Victory");
  assert.equal(recordTone("Draw"),"neutral");
  assert.equal(recordTone("Defeat"),"defeat");
  assert.equal(matchRecordsHref("Training","a/b",true),"/profile/records/a%2Fb/replay?mode=training");
});
test("record details tolerate missing metadata and invalid durations without altering history",()=>{
  const old={id:"old",at:"2026-11-29T10:00:00Z",opponent:null,score:{bad:true}} as unknown as MatchResultRecord;
  const shown=displayMatchRecord(old);
  assert.equal(shown.opponent,"Unknown Brawler");
  assert.equal(shown.score,"");
  assert.equal(shown.result,"Unknown result");
  assert.equal(old.opponent,null);
  assert.equal(recordDuration({at:old.at,startedAt:"invalid"}),null);
  assert.equal(recordDuration({at:old.at,startedAt:"2026-11-29T11:00:00Z"}),null);
  assert.equal(recordDuration({at:old.at,startedAt:"2026-11-29T09:38:10Z"}),"21m 50s");
  assert.equal(recordDate("invalid"),"Date unavailable");
});
test("retained replay summaries rather than stale flags determine playback availability",()=>{
  const server=make("server",10);
  assert.equal(replayAvailability(server,undefined,undefined),"checking");
  assert.equal(replayAvailability(server,null,undefined),"unknown");
  assert.equal(replayAvailability(server,new Set(),undefined),"unavailable");
  assert.equal(replayAvailability(server,new Set(["server"]),undefined),"available");
  const local={...server,replayStorage:"local" as const,replayId:"local"};
  assert.equal(replayAvailability(local,undefined,new Map([["local",true]])),"available");
  assert.equal(replayAvailability(local,undefined,new Map([["local",false]])),"unavailable");
  assert.equal(replayAvailability(local,undefined,new Map([["local",null]])),"unknown");
  const logged={...server,log:[{message:"Recorded event"}]} as MatchResultRecord;
  assert.equal(replayAvailability(logged,new Set(),undefined),"log");
  assert.equal(canOpenRecording("unknown"),true);
  assert.equal(canOpenRecording("unavailable"),false);
});
test("spectator header derives both names and final scores from recorded state and perspective",()=>{
  const frames=[{index:0,state:{phase:"result",winner:"a",players:[{id:"a",name:"Alpha"},{id:"b",name:"Beta"}],series:{a:2,b:1}}}] as unknown as ReplayFrame[];
  const result=replayParticipants(frames,"b");
  assert.deepEqual(result,{first:{name:"Beta",score:"1",winner:false},second:{name:"Alpha",score:"2",winner:true},completed:true});
  assert.equal(replayParticipants(frames,"spectator").first.name,"Alpha");
  const draw=[{...frames[0],state:{...frames[0].state,winner:undefined,series:{a:1,b:1}}}] as unknown as ReplayFrame[];
  assert.equal(replayParticipants(draw,"a").first.winner,false);
  assert.equal(replayParticipants(draw,"a").second.winner,false);
  const partial=[{...frames[0],state:{...frames[0].state,phase:"power"}}] as ReplayFrame[];
  assert.equal(replayParticipants(partial,"a").first.score,"—");
  assert.equal(replayParticipants([],undefined).first.name,"Unknown Brawler");
});
test("canonical record and replay routes replace old filters and inspector",()=>{
  const source=(path:string)=>readFileSync(path,"utf8");
  const records=source("components/routes/MatchRecordsScreen.tsx");
  const theatre=source("components/replay/ReplayTheatre.tsx");
  const css=source("components/replay/ReplayTheatre.module.css");
  assert.match(records,/recentMatchRecords\(history as MatchResultRecord\[\],MAX_MATCH_RECORDS\)/);
  assert.match(records,/visibleMatchRecords\(records,mode\)/);
  assert.doesNotMatch(records,/formatFilter|sectionToolbar|setFilter|<select|Search opponents|Pagination/);
  assert.match(records,/useMatchArchiveStatus/);
  assert.match(records,/MatchRecordDialog/);
  assert.match(records,/dynamic\(\(\)=>import\("\.\.\/replay\/ReplayTheatre"\)/);
  assert.match(theatre,/replayParticipants\(bundle\?\.frames/);
  assert.match(theatre,/aria-label="Last replay frame"/);
  assert.match(theatre,/aria-label="Playback speed"/);
  assert.match(theatre,/logOpen&&<aside/);
  assert.match(theatre,/Download Replay Debug Data/);
  assert.doesNotMatch(theatre,/styles\.inspector|nearbyFrames|vs \{record\.opponent\}/);
  assert.doesNotMatch(css,/\.inspector|select\s*\{\s*display:\s*none/);
  assert.equal(existsSync("components/routes/HistoryScreen.tsx"),false);
  assert.match(source("app/(workspace)/history/[[...segments]]/page.tsx"),/encodeURIComponent\(segments\[0\]\)\+"\/replay"/);
});
