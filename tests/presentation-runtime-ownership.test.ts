import assert from "node:assert/strict";
import {test} from "node:test";
import {MotionRuntime,type MotionDriver} from "../components/game-screen-v2/animation/core/motionRuntime";
function fixture(){
 let now=0,id=0;const frames=new Map<number,(time:number)=>void>();
 const driver:MotionDriver={now:()=>now,request:fn=>{frames.set(++id,fn);return id;},cancel:key=>{frames.delete(key);},timeout:()=>++id,clearTimeout:()=>{}};
 return {runtime:new MotionRuntime(driver),advance:(ms:number)=>{now+=ms;const callbacks=[...frames.values()];frames.clear();callbacks.forEach(fn=>fn(now));}};
}
test("queued presentation acquires resources only when active and releases on cancellation",()=>{
 const {runtime,advance}=fixture();const events:string[]=[];
 runtime.schedule({id:"a",resource:"card",duration:100,onFrame:()=>{}});
 runtime.schedule({id:"b",resource:"card",policy:"sequential",duration:100,blocking:true,focus:"strong",acquire:scope=>{events.push("acquire");scope.own(()=>events.push("release"));},onFrame:()=>{}});
 assert.equal(runtime.blocking,true);assert.deepEqual(events,[]);advance(100);assert.deepEqual(events,["acquire"]);assert.equal(runtime.focus.opacity,.85);
 runtime.cancelAll();assert.deepEqual(events,["acquire","release"]);assert.equal(runtime.blocking,false);assert.equal(runtime.focus.opacity,0);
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
