import assert from "node:assert/strict";
import test from "node:test";
import {accountRequestIdentityMatches,controllerCacheKey,readControllerCache,writeControllerCache,removeControllerCache,registerIdentityPreflight,flushBeforeIdentityChange} from "../lib/identity-transition";

test("controller credentials are isolated by identity, membership and series",()=>{
  const values=new Map<string,string>();
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,"sessionStorage");
  Object.defineProperty(globalThis,"sessionStorage",{configurable:true,value:{getItem:(key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>values.set(key,value),removeItem:(key:string)=>values.delete(key)}});
  try{
    writeControllerCache("guest","member-g","series-g","cap-g","ctrl-g");
    writeControllerCache("account:a","member-a","series-a","cap-a","ctrl-a");
    assert.deepEqual(readControllerCache("account:a","member-a","series-a"),{"x-match-capability":"cap-a","x-match-controller":"ctrl-a"});
    assert.deepEqual(readControllerCache("guest","member-g","series-g"),{"x-match-capability":"cap-g","x-match-controller":"ctrl-g"});
    assert.deepEqual(readControllerCache("account:a","member-g","series-g"),{});
    assert.deepEqual(readControllerCache("guest","member-a","series-a"),{});
    assert.deepEqual(readControllerCache("account:a","member-a","series-b"),{});
    assert.notEqual(controllerCacheKey("a:b","c","d"),controllerCacheKey("a","b:c","d"));
    removeControllerCache("account:a","member-a","series-a");
    assert.deepEqual(readControllerCache("account:a","member-a","series-a"),{});
    assert.deepEqual(readControllerCache("guest","member-g","series-g"),{"x-match-capability":"cap-g","x-match-controller":"ctrl-g"});
  }finally{if(descriptor)Object.defineProperty(globalThis,"sessionStorage",descriptor);else Reflect.deleteProperty(globalThis,"sessionStorage");}
});
test("identity preflight awaits checkpoint work and propagates failure",async()=>{
  let finish!:()=>void;
  let completed=false;
  const cleanup=registerIdentityPreflight(async()=>{await new Promise<void>(resolve=>{finish=resolve;});completed=true;});
  try{
    const pending=flushBeforeIdentityChange();
    assert.equal(completed,false);
    finish();await pending;assert.equal(completed,true);
    const remove=registerIdentityPreflight(async()=>{throw new Error("checkpoint failed");});
    cleanup();
    try{await assert.rejects(flushBeforeIdentityChange(),/checkpoint failed/);}finally{remove();}
    await flushBeforeIdentityChange();
  }finally{cleanup();}
});
test("account request fence accepts only matching authenticated identities",()=>{
  assert.equal(accountRequestIdentityMatches("a","a"),true);
  assert.equal(accountRequestIdentityMatches("a","b"),false);
  assert.equal(accountRequestIdentityMatches("guest","a"),false);
  assert.equal(accountRequestIdentityMatches(null,"a"),true);
});
