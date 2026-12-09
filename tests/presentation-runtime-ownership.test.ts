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
