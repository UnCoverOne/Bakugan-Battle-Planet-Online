import assert from "node:assert/strict";
import test from "node:test";
import {existsSync,readFileSync} from "node:fs";
import {AudioMixer,audioMix,MAX_EFFECT_VOICES,type PresentationAudio} from "../components/application/audio/AudioMixer";
import {SOUND_LIBRARY,type SoundName} from "../components/application/audio/soundLibrary";
import {MotionRuntime,type MotionDriver} from "../components/gameplay/animation/core/motionRuntime";

function fakeContext(){
 let created=0,stopped=0,closed=0;
 const connections:unknown[][]=[];
 const param=()=>({value:0,setValueAtTime(value:number){this.value=value;},exponentialRampToValueAtTime(value:number){this.value=value;},setTargetAtTime(value:number){this.value=value;},cancelScheduledValues(){}});
 const node=()=>({connect(destination:unknown){connections.push([this,destination]);return destination;},disconnect(){}});
 const source=()=>({...node(),frequency:param(),playbackRate:param(),onended:null as (()=>void)|null,start(){created++;},stop(){stopped++;}});
 const ctx={state:"suspended",currentTime:0,sampleRate:8000,destination:node(),createGain:()=>({...node(),gain:param()}),
   createDynamicsCompressor:()=>({...node(),threshold:param(),knee:param(),ratio:param(),attack:param(),release:param()}),
   createOscillator:source,createBufferSource:source,createBiquadFilter:()=>({...node(),frequency:param()}),
   createBuffer:(_channels:number,size:number)=>({getChannelData:()=>new Float32Array(size)}),
   resume(){this.state="running";return Promise.resolve();},suspend(){this.state="suspended";return Promise.resolve();},close(){this.state="closed";closed++;return Promise.resolve();},
 };
 return {context:ctx as unknown as AudioContext,connections,get created(){return created;},get stopped(){return stopped;},get closed(){return closed;}};
}
function runtimeFixture(){
 let now=0,id=0;const frames=new Map<number,(time:number)=>void>(),timers=new Map<number,()=>void>();
 const driver:MotionDriver={now:()=>now,request:fn=>{frames.set(++id,fn);return id;},cancel:key=>{frames.delete(key);},timeout:fn=>{timers.set(++id,fn);return id;},clearTimeout:key=>{timers.delete(key);}};
 const played:{name:SoundName;group:string;rate:number}[]=[],stopped:string[]=[];
 const audio:PresentationAudio={play:(name,group,rate)=>played.push({name,group,rate}),stop:group=>stopped.push(group),stopAll:()=>stopped.push("*")};
 const runtime=new MotionRuntime(driver,audio);
 return {runtime,played,stopped,advance(ms:number){now+=ms;const callbacks=[...frames.values()];frames.clear();for(const callback of callbacks)callback(now);}};
}
test("shared mix uses normalized preferences and one master",()=>{
 assert.deepEqual(audioMix({masterVolume:40,uiSoundsEnabled:false,gameSoundVolume:25,musicEnabled:false}),{master:.4,interface:0,battlefield:.25,sequence:.25,alert:.25,notification:.55,music:0});
 assert.equal(audioMix({gameSoundsEnabled:false,gameSoundVolume:20}).battlefield,0);
 assert.equal(audioMix({gameSoundVolume:20}).sequence,.2);
 assert.equal(audioMix({masterVolume:0}).master,0);
});
test("all effects and music route through one graph, voices are scoped and mute stops active effects",()=>{
 const fake=fakeContext();let contexts=0;
 const mixer=new AudioMixer({},()=>{contexts++;return fake.context;});
 const a=mixer.createScope(),b=mixer.createScope();
 a.play("draw","one",1);assert.equal(fake.created,0);
 const graph=mixer.graph()!;assert.equal(mixer.graph(),graph);assert.equal(contexts,1);
 mixer.unlock();a.play("draw","one",1);b.play("armor","one",1);mixer.click();
 assert.equal(mixer.voiceCount,3);
 assert.ok(fake.connections.some(([from,to])=>from===graph.buses.music&&to===graph.limiter));
 a.stop("one");assert.equal(mixer.voiceCount,2);
 mixer.configure({gameSoundsEnabled:false});assert.equal(mixer.voiceCount,1);
 mixer.configure({masterVolume:0});assert.equal(mixer.voiceCount,0);
 mixer.dispose();assert.equal(fake.closed,1);
});
test("voice budget protects high priority cues and hidden tabs discard instead of queueing",()=>{
 const fake=fakeContext(),mixer=new AudioMixer({},()=>fake.context),scope=mixer.createScope();
 mixer.unlock();
 for(let i=0;i<MAX_EFFECT_VOICES;i++)scope.play("victory",String(i),1);
 assert.equal(mixer.voiceCount,MAX_EFFECT_VOICES);
 const count=fake.created;mixer.click();assert.equal(fake.created,count);
 scope.play("alternate-impact","impact",1);assert.equal(mixer.voiceCount,MAX_EFFECT_VOICES);
 mixer.setHidden(true);assert.equal(mixer.voiceCount,0);scope.play("draw","hidden",1);
 mixer.setHidden(false);assert.equal(mixer.voiceCount,0);
 mixer.dispose();
});
test("logical milestones obey delay, pause, speed and skip; sound never blocks",()=>{
 const f=runtimeFixture(),{runtime}=f;
 const cancel=runtime.schedule({id:"coin",resource:"coin",duration:1000,delay:100,cues:[{at:0,sound:"coin-toss"},{at:500,sound:"coin-land"}],onFrame:()=>{}});
 assert.equal(f.played.length,0);f.advance(100);assert.deepEqual(f.played.map(c=>c.name),["coin-toss"]);
 assert.equal(runtime.blocking,false);runtime.configure(1,true);f.advance(1000);assert.equal(f.played.length,1);
 runtime.configure(2,false);f.advance(250);assert.equal(f.played[1]?.name,"coin-land");assert.equal(f.played[1]?.rate,2);
 cancel("skipped");assert.ok(f.stopped.includes(f.played[0].group));assert.equal(runtime.active,false);
});
test("supersession, stale milestones, duplicate attempts and failure clean up without replaying cues",()=>{
 const f=runtimeFixture(),{runtime}=f;
 const plan={resource:"effect",duration:1000,cues:[{at:0,sound:"armor" as const},{at:100,sound:"damage" as const}],onFrame:()=>{}};
 runtime.schedule({id:"a",cueKey:"semantic",...plan});
 runtime.schedule({id:"a",cueKey:"semantic",...plan}); // rejected duplicate must not stop accepted voice
 assert.equal(f.played.length,1);assert.ok(!f.stopped.includes(f.played[0].group));
 runtime.schedule({id:"b",cueKey:"semantic",...plan});assert.equal(f.played.length,1);
 assert.ok(f.stopped.includes(f.played[0].group));f.advance(500);assert.equal(f.played.length,1);
 runtime.schedule({id:"failed",resource:"error",duration:100,cues:[{at:0,sound:"draw"}],onFrame:()=>{throw Error("renderer");}});
 assert.equal(f.played.length,1);runtime.cancelAll();assert.equal(runtime.active,false);assert.equal(f.stopped.at(-1),"*");
});
test("sound library is bounded, valid and has a distinct cue for each important sequence",()=>{
 for(const profile of Object.values(SOUND_LIBRARY)){
   assert.ok(profile.layers.length>0&&profile.layers.length<=4);
   for(const layer of profile.layers){assert.ok(layer.length>0&&layer.gain>0&&layer.gain<=.12&&layer.from>0&&layer.to>0);assert.ok((layer.at??0)+layer.length<=1);}
 }
 for(const name of ["coin-land","roll-result","tie-equal","armor","alternate-impact","alternate-victory","victory","defeat","draw-game"] as const)assert.ok(SOUND_LIBRARY[name]);
});
test("legacy controllers are gone; both live and Replay share audio and music routing",()=>{
 const read=(name:string)=>readFileSync(new URL("../"+name,import.meta.url),"utf8");
 assert.equal(existsSync("components/application/UISoundLayer.tsx"),false);
 assert.equal(existsSync("components/gameplay/GameplaySoundLayer.tsx"),false);
 assert.match(read("components/application/AppShell.tsx"),/<AudioProvider(?: [^>]*)?>[\s\S]*<MusicLayer/);
 assert.match(read("components/application/MusicLayer.tsx"),/gain\.connect\(graph\.buses\.music\)/);
 assert.match(read("components/gameplay/animation/GameplayAnimationProvider.tsx"),/<PresentationAudioCues/);
 assert.match(read("components/replay/ReplayBattlefield.tsx"),/<GameplayAnimationProvider/);
 assert.doesNotMatch(read("components/gameplay/animation/definitions/PresentationAudioCues.tsx"),/setTimeout|requestAnimationFrame|runtime\.schedule/);
});

test("mobile background suspension belongs to the mixer and visible resume cannot revive an effect",async()=>{
 const fake=fakeContext(),mixer=new AudioMixer({},()=>fake.context),scope=mixer.createScope();
 mixer.unlock();scope.play("draw","before",1);assert.equal(mixer.voiceCount,1);
 mixer.setHidden(true,true);assert.equal(fake.context.state,"suspended");assert.equal(mixer.voiceCount,0);
 mixer.setHidden(false);await Promise.resolve();assert.equal(fake.context.state,"running");assert.equal(mixer.voiceCount,0);
 mixer.dispose();
});

test("externally closed audio context releases stale voices before recreating the graph",async()=>{
 const first=fakeContext(),second=fakeContext();let count=0;
 const mixer=new AudioMixer({},()=>++count===1?first.context:second.context),scope=mixer.createScope();
 mixer.unlock();scope.play("draw","old",1);assert.equal(mixer.voiceCount,1);
 await first.context.close();mixer.unlock();
 assert.equal(count,2);assert.equal(mixer.voiceCount,0);assert.ok(first.stopped>0);
 scope.play("draw","new",1);assert.equal(mixer.voiceCount,1);
 mixer.dispose();assert.equal(mixer.voiceCount,0);assert.equal(second.closed,1);
});


test("social notification voices coalesce, up-prioritize and respect independent mute",()=>{
 const fake=fakeContext(),mixer=new AudioMixer({},()=>fake.context);
 mixer.notification("message");assert.equal(fake.created,0);
 mixer.unlock();mixer.notification("message");assert.equal(mixer.voiceCount,1);
 const first=fake.created;mixer.notification("message");assert.equal(fake.created,first);
 mixer.notification("invite");assert.equal(mixer.voiceCount,1);assert.ok(fake.created>first);
 mixer.configure({notificationSoundsEnabled:false});assert.equal(mixer.voiceCount,0);
 mixer.notification("friend");assert.equal(mixer.voiceCount,0);
 mixer.dispose();
});
