import {playAccents} from "../components/gameplay/animation/primitives/elementMotion";
import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {meaningfulViewportChange} from "../components/gameplay/animation/core/viewportStability";
import {MotionRuntime,type MotionDriver} from "../components/gameplay/animation/core/motionRuntime";
function fixture(){
 let now=0,id=0,watchdogRequests=0;const frames=new Map<number,(time:number)=>void>();
 const timers=new Map<number,{at:number;callback:()=>void}>();
 const driver:MotionDriver={now:()=>now,request:fn=>{frames.set(++id,fn);return id;},cancel:key=>{frames.delete(key);},timeout:(callback,ms)=>{watchdogRequests++;timers.set(++id,{at:now+ms,callback});return id;},clearTimeout:key=>{timers.delete(key);}};
 return {runtime:new MotionRuntime(driver),get pendingFrames(){return frames.size;},get pendingTimers(){return timers.size;},get watchdogRequests(){return watchdogRequests;},advance:(ms:number)=>{now+=ms;const callbacks=[...frames.values()];frames.clear();callbacks.forEach(fn=>fn(now));},advanceWithoutFrames:(ms:number)=>{now+=ms;for(const [key,timer] of [...timers])if(timer.at<=now&&timers.delete(key))timer.callback();}};
}
test("queued presentation acquires resources only when active and releases on cancellation",()=>{
 const {runtime,advance}=fixture();const events:string[]=[];
 runtime.schedule({id:"a",resource:"card",duration:100,onFrame:()=>{}});
 runtime.schedule({id:"b",resource:"card",policy:"sequential",duration:100,blocking:true,focus:"strong",acquire:scope=>{events.push("acquire");scope.own(()=>events.push("release"));},onFrame:()=>{}});
 assert.equal(runtime.blocking,true);assert.deepEqual(events,[]);advance(100);assert.deepEqual(events,["acquire"]);assert.equal(runtime.focusOpacity,.85);
 runtime.cancelAll();assert.deepEqual(events,["acquire","release"]);assert.equal(runtime.blocking,false);assert.equal(runtime.focusOpacity,0);
});
test("failed acquisition releases already registered resources",()=>{
 const {runtime}=fixture();let released=0;
 runtime.schedule({id:"a",resource:"card",duration:100,blocking:true,acquire:scope=>{scope.own(()=>released++);throw Error("failure");},onFrame:()=>{}});
 assert.equal(released,1);assert.equal(runtime.blocking,false);
});

test("exclusive shared resource rejects parallel overlap and replacement retires queued owners",()=>{
 const {runtime,advance}=fixture();const reasons:string[]=[];
 runtime.schedule({id:"a",resource:"sequence-a",resources:["card:1"],duration:100,onFrame:()=>{},onSettle:r=>reasons.push("a:"+r)});
 runtime.schedule({id:"b",resource:"sequence-b",resources:["card:1"],policy:"sequential",duration:100,blocking:true,onFrame:()=>{},onSettle:r=>reasons.push("b:"+r)});
 runtime.schedule({id:"c",resource:"sequence-c",resources:["card:1"],policy:"parallel",duration:100,onFrame:()=>{},onSettle:r=>reasons.push("c:"+r)});
 runtime.schedule({id:"d",resource:"sequence-d",resources:["card:1"],policy:"replace",duration:100,onFrame:()=>{},onSettle:r=>reasons.push("d:"+r)});
 assert.deepEqual(reasons,["c:budget","a:superseded","b:superseded"]);assert.equal(runtime.blocking,false);
 advance(100);assert.equal(reasons.at(-1),"d:complete");
});
test("duplicate cancellation handle cannot cancel original task",()=>{
 const {runtime,advance}=fixture();let settled=0;
 runtime.schedule({id:"same",resource:"card",duration:100,blocking:true,onFrame:()=>{},onSettle:()=>settled++});
 const cancelDuplicate=runtime.schedule({id:"same",resource:"card",duration:100,blocking:true,onFrame:()=>{}});
 cancelDuplicate();assert.equal(runtime.blocking,true);assert.equal(settled,0);advance(100);assert.equal(settled,1);assert.equal(runtime.blocking,false);
});
test("delayed acquisition respects pause and cancellation",()=>{
 const {runtime,advance}=fixture();let acquired=0;
 runtime.schedule({id:"later",resource:"card",duration:100,delay:100,blocking:true,acquire:()=>{acquired++;},onFrame:()=>{}});
 advance(50);runtime.configure(1,true);advance(200);assert.equal(acquired,0);
 runtime.configure(1,false);advance(50);assert.equal(acquired,1);runtime.cancelAll();assert.equal(runtime.blocking,false);
});

test("retained scenes reserve resources without running a clock or blocking replay",()=>{
 const f=fixture(),{runtime}=f;const events:string[]=[];
 const close=runtime.schedule({id:"scene",resource:"card:1",duration:null,focus:"subtle",acquire:scope=>{events.push("scene");scope.own(()=>events.push("release"));},onFrame:()=>{}});
 assert.equal(runtime.focusOpacity,.30);assert.equal(runtime.blocking,false);assert.equal(f.pendingFrames,0);
 runtime.schedule({id:"next",resource:"card:1",policy:"sequential",duration:100,blocking:true,acquire:()=>{events.push("next");},onFrame:()=>{}});
 assert.equal(f.pendingFrames,0);assert.deepEqual(events,["scene"]);close();assert.deepEqual(events,["scene","release","next"]);assert.equal(runtime.focusOpacity,0);
 f.advance(100);assert.equal(runtime.blocking,false);assert.equal(f.pendingFrames,0);
});
test("a retained scene activated during a frame owns its effects immediately",()=>{
 const f=fixture(),{runtime}=f;let acquired=0;
 runtime.schedule({id:"parent",resource:"parent",duration:100,onFrame:()=>{runtime.schedule({id:"child",resource:"child",duration:null,acquire:()=>{acquired++;},onFrame:()=>{}});}});
 assert.equal(acquired,1);runtime.cancelAll();assert.equal(f.pendingFrames,0);
});

test("skip and failure settle through the same cleanup contract with distinct reasons",()=>{
 const {runtime}=fixture(),reasons:string[]=[];
 const skip=runtime.schedule({id:"skip",resource:"sequence",duration:100,blocking:true,acquire:scope=>{scope.own(()=>reasons.push("released"));},onFrame:()=>{},onSettle:reason=>reasons.push(reason)});
 skip("skipped");skip();assert.deepEqual(reasons,["released","skipped"]);assert.equal(runtime.blocking,false);
 runtime.schedule({id:"fail",resource:"sequence",duration:100,focus:"strong",onFrame:()=>{throw Error("renderer");},onSettle:reason=>reasons.push(reason)});
 assert.deepEqual(reasons,["released","skipped","failed"]);assert.equal(runtime.focusOpacity,0);
});

test("viewport invalidation distinguishes geometry changes from incidental browser chrome",()=>{
 const base={width:1024,height:768,scale:1};
 assert.equal(meaningfulViewportChange(base,{...base}),false);
 assert.equal(meaningfulViewportChange(base,{...base,height:699}),false);
 assert.equal(meaningfulViewportChange(base,{...base,width:1025}),true);
 assert.equal(meaningfulViewportChange(base,{...base,height:628}),true);
 assert.equal(meaningfulViewportChange(base,{...base,scale:1.05}),true);
});
test("a presentation created while Replay is paused does not advance until resumed",()=>{
 const {runtime,advance}=fixture();const progress:number[]=[];const settled:string[]=[];
 runtime.configure(1,true);
 runtime.schedule({id:"paused",resource:"card",duration:100,onFrame:value=>progress.push(value),onSettle:reason=>settled.push(reason)});
 advance(150);assert.ok(progress.every(value=>value===0));assert.equal(settled.length,0);
 runtime.configure(1,false);advance(50);assert.equal(progress.at(-1),.5);
 advance(50);assert.deepEqual(settled,["complete"]);assert.equal(runtime.active,false);
});

test("card geometry listeners have symmetric ownership and no second viewport observer",()=>{
 const provider=readFileSync(new URL("../components/gameplay/animation/GameplayAnimationProvider.tsx",import.meta.url),"utf8");
 for(const [target,event,handler,options] of [["window","pointerdown","pointer",",true"],["window","bbp-viewport-stable","stable",""],["document","visibilitychange","visibility",""]]){
  assert.ok(provider.includes(target+'.addEventListener("'+event+'",'+handler+options+')'));
  assert.ok(provider.includes(target+'.removeEventListener("'+event+'",'+handler+options+')'));
 }
 assert.doesNotMatch(provider,/(?:add|remove)EventListener\("(?:resize|orientationchange)"/);
});
test("watchdog settles a stalled frame clock and releases exact visibility and focus leases",()=>{
 const f=fixture(),{runtime}=f;const attributes=new Map([["data-animation-owned","existing"]]);
 const element={inert:false,getAttribute:(key:string)=>attributes.get(key)??null,setAttribute:(key:string,value:string)=>attributes.set(key,value),removeAttribute:(key:string)=>attributes.delete(key)};
 const reasons:string[]=[];
 runtime.schedule({id:"stalled",resource:"card",duration:100,blocking:true,focus:"strong",acquire:scope=>{scope.hide(element as unknown as Element);},onFrame:()=>{},onSettle:r=>reasons.push(r)});
 assert.equal(element.inert,true);assert.equal(runtime.focusOpacity,.85);assert.equal(f.pendingTimers,1);
 f.advanceWithoutFrames(300);
 assert.deepEqual(reasons,["complete"]);assert.equal(element.inert,false);assert.equal(attributes.get("data-animation-owned"),"existing");assert.equal(runtime.focusOpacity,0);assert.equal(runtime.blocking,false);assert.equal(f.pendingFrames,0);assert.equal(f.pendingTimers,0);
});
test("repeated cancellation leaves no pending frames, watchdogs, focus or blockers",()=>{
 const f=fixture(),{runtime}=f;let acquired=0,released=0,settled=0;
 for(let i=0;i<100;i++){
  runtime.schedule({id:"match-"+i,resource:"card",duration:100,blocking:true,focus:"strong",acquire:scope=>{acquired++;scope.own(()=>released++);},onFrame:()=>{},onSettle:()=>settled++});
  runtime.schedule({id:"queued-"+i,resource:"card",policy:"sequential",duration:100,blocking:true,acquire:()=>{throw Error("queued work must not acquire");},onFrame:()=>{},onSettle:()=>settled++});
  runtime.cancelAll();runtime.cancelAll();
  assert.equal(runtime.active,false);assert.equal(runtime.blocking,false);assert.equal(runtime.focusOpacity,0);assert.equal(f.pendingFrames,0);assert.equal(f.pendingTimers,0);
 }
 assert.equal(acquired,100);assert.equal(released,100);assert.equal(settled,200);
});
test("changing playback speed preserves elapsed progress; pausing disarms frame and watchdog",()=>{
 const f=fixture(),{runtime}=f;const progress:number[]=[];const reasons:string[]=[];
 runtime.schedule({id:"speed",resource:"card",duration:1000,blocking:true,onFrame:p=>progress.push(p),onSettle:r=>reasons.push(r)});
 f.advance(250);assert.equal(progress.at(-1),.25);
 runtime.configure(2,false);f.advance(125);assert.equal(progress.at(-1),.5);
 runtime.configure(2,true);assert.equal(f.pendingFrames,0);assert.equal(f.pendingTimers,0);
 f.advance(2000);assert.equal(progress.at(-1),.5);
 runtime.configure(.5,false);f.advance(500);assert.equal(progress.at(-1),.75);
 f.advance(500);assert.deepEqual(reasons,["complete"]);assert.equal(runtime.blocking,false);
});

test("regular frames reuse a watchdog and a faster rate brings its deadline forward",()=>{
 const f=fixture(),{runtime}=f;
 runtime.schedule({id:"long",resource:"card",duration:1000,blocking:true,onFrame:()=>{}});
 for(let i=0;i<20;i++)f.advance(16);
 assert.equal(f.watchdogRequests,1);assert.equal(f.pendingTimers,1);assert.equal(f.pendingFrames,1);
 runtime.configure(2,false);assert.equal(f.watchdogRequests,2);
 f.advanceWithoutFrames(600);assert.equal(runtime.active,false);assert.equal(runtime.blocking,false);assert.equal(f.pendingTimers,0);assert.equal(f.pendingFrames,0);
});

test("a whole board update uses one nonblocking clock slot and releases every track on seek",()=>{
 const {runtime,advance}=fixture();
 let releases=0;
 const tracks=Array.from({length:24},()=>({currentTime:0,pause(){},cancel(){releases++;}}));
 playAccents(runtime,tracks.map(track=>({
   target:{isConnected:true,animate:()=>track} as unknown as Element,
   frames:[{opacity:0},{opacity:1}],duration:200,
 })),"board:feedback");
 assert.equal(runtime.inspect().active,1);
 assert.equal(runtime.blocking,false);
 advance(60);
 assert.equal(tracks[0].currentTime,60);
 runtime.configure(1,true);
 advance(1000);
 assert.equal(tracks[0].currentTime,60);
 runtime.cancelAll("seek");
 assert.equal(releases,24);
 assert.equal(runtime.active,false);
});
