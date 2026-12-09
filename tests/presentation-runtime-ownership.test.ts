import assert from "node:assert/strict";
import {test} from "node:test";
import {meaningfulViewportChange} from "../components/game-screen-v2/animation/core/viewportStability";
import {MotionRuntime,type MotionDriver} from "../components/game-screen-v2/animation/core/motionRuntime";
function fixture(){
 let now=0,id=0;const frames=new Map<number,(time:number)=>void>();
 const driver:MotionDriver={now:()=>now,request:fn=>{frames.set(++id,fn);return id;},cancel:key=>{frames.delete(key);},timeout:()=>++id,clearTimeout:()=>{}};
 return {runtime:new MotionRuntime(driver),get pendingFrames(){return frames.size;},advance:(ms:number)=>{now+=ms;const callbacks=[...frames.values()];frames.clear();callbacks.forEach(fn=>fn(now));}};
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
