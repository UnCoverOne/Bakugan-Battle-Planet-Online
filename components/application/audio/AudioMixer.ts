import {configureAmbientAudioSession} from "./audioEnvironment";
import {normalizeAppSettings} from "../../../lib/settings-preferences";
import {NOTIFICATION_SOUNDS,type NotificationKind} from "./notificationSounds";
import {SOUND_LIBRARY,type SoundBus,type SoundName,type Tone} from "./soundLibrary";

export type PresentationAudio={play:(name:SoundName,group:string,rate:number)=>void;stop:(group:string)=>void;stopAll:()=>void;activeVoices?:()=>number};
type CueStatus="played"|"muted"|"autoplay locked"|"hidden"|"unavailable"|"voice limit"|"failed";
type CueObservation={name:SoundName;group:string;rate:number;status:CueStatus};
type Bus=SoundBus|"music";
type Mix=Record<Bus|"master",number>;
type Graph={context:AudioContext;master:GainNode;limiter:DynamicsCompressorNode;buses:Record<Bus,GainNode>;noise:AudioBuffer|null};
type Voice={owner:symbol;group:string;bus:SoundBus;priority:number;stop:()=>void};
const buses:Bus[]=["interface","battlefield","sequence","alert","notification","music"];
export const MAX_EFFECT_VOICES=12;
export function audioMix(settings:unknown):Mix{
 const s=normalizeAppSettings(settings),game=s.gameSoundsEnabled?(s.gameSoundVolume??55)/100:0;
 return {master:(s.masterVolume??100)/100,interface:s.uiSoundsEnabled?(s.uiSoundVolume??70)/100:0,battlefield:game,sequence:game,alert:game,notification:s.notificationSoundsEnabled===false?0:(s.notificationSoundVolume??55)/100,music:s.musicEnabled===false?0:1};
}
function browserContext(){
 if(typeof window==="undefined")return null;
 const Api=window.AudioContext??(window as typeof window&{webkitAudioContext?:typeof AudioContext}).webkitAudioContext;
 return Api?new Api():null;
}
/** One application-owned Web Audio graph. The presentation clock only emits
 * cues; the mixer owns voices and routing. Music owns its track transport. */
export class AudioMixer{
 private value:Graph|null=null;
 private mix:Mix;
 private unlocked=false;
 private hidden=false;
 private voices=new Set<Voice>();
 private unlockListeners=new Set<()=>void>();
 private ui=Symbol("interface");
 private social=Symbol("notification");
 private notificationBuffers=new Map<string,AudioBuffer>();
 private notificationLoads=new Set<string>();
 private lastNotificationAt=-Infinity;
 private lastNotificationPriority=0;

 constructor(settings:unknown,private readonly createContext:()=>AudioContext|null=browserContext){this.mix=audioMix(settings);}
 private releaseGraph(graph:Graph){
   for(const node of [...Object.values(graph.buses),graph.limiter,graph.master]){try{node.disconnect();}catch{/* already disconnected */}}
   if(graph.context.state!=="closed")void graph.context.close().catch(()=>{});
 }
 graph():Graph|null{
   if(this.value?.context.state==="closed"){
     for(const voice of [...this.voices])voice.stop();
     this.releaseGraph(this.value);this.value=null;this.notificationBuffers.clear();this.notificationLoads.clear();this.lastNotificationAt=-Infinity;this.lastNotificationPriority=0;
   }
   if(this.value)return this.value;
   let context:AudioContext|null=null;
   try{
     configureAmbientAudioSession();context=this.createContext();if(!context)return null;
     const master=context.createGain(),limiter=context.createDynamicsCompressor(),channels={} as Record<Bus,GainNode>;
     limiter.threshold.value=-5;limiter.knee.value=6;limiter.ratio.value=12;limiter.attack.value=.003;limiter.release.value=.15;
     master.gain.value=this.mix.master;limiter.connect(master);master.connect(context.destination);
     for(const bus of buses){const gain=context.createGain();gain.gain.value=this.mix[bus];gain.connect(limiter);channels[bus]=gain;}
     this.value={context,master,limiter,buses:channels,noise:null};return this.value;
   }catch{if(context)void context.close().catch(()=>{});return null;}
 }
 configure(settings:unknown){
   this.mix=audioMix(settings);
   const graph=this.value;
   if(graph&&graph.context.state!=="closed"){const now=graph.context.currentTime;
     const apply=(gain:GainNode,value:number)=>{gain.gain.cancelScheduledValues(now);gain.gain.setTargetAtTime(value,now,.015);};
     apply(graph.master,this.mix.master);for(const bus of buses)apply(graph.buses[bus],this.mix[bus]);
   }
   for(const voice of [...this.voices])if(!this.mix.master||!this.mix[voice.bus])voice.stop();
 }
 get isUnlocked(){return this.unlocked;}
 get voiceCount(){return this.voices.size;}
 onUnlock(listener:()=>void){this.unlockListeners.add(listener);return()=>{this.unlockListeners.delete(listener);};}
 resume(){
   if(!this.unlocked||this.hidden)return;
   const context=this.graph()?.context;if(context&&context.state!=="running"&&context.state!=="closed")void context.resume().catch(()=>{});
 }
 unlock(){
   if(this.hidden)return;
   const notify=!this.unlocked||this.value?.context.state!=="running";
   this.unlocked=true;this.resume();
   if(!notify)return;
   const graph=this.value;if(graph&&this.mix.notification&&this.mix.master)for(const entry of Object.values(NOTIFICATION_SOUNDS))if(entry.sample)this.loadNotificationBuffer(graph,entry.sample);
   for(const listener of [...this.unlockListeners]){try{listener();}catch{/* optional transport */}}
 }
 setHidden(hidden:boolean,suspendContext=false){
   this.hidden=hidden;
   if(!hidden){this.resume();return;}
   for(const voice of [...this.voices])voice.stop();
   const graph=this.value;
   if(suspendContext&&graph?.context.state==="running"){
     void graph.context.suspend().then(()=>{if(!this.hidden&&this.value===graph)this.resume();}).catch(()=>{});
   }
 }
 createScope(observe?:(cue:CueObservation)=>void):PresentationAudio{
   const owner=Symbol("battlefield");
   return {play:(name,group,rate)=>{
     const status=this.play(owner,name,group,rate);
     try{observe?.({name,group,rate,status});}catch{/* diagnostic observer */}
   },stop:group=>this.stop(owner,group),stopAll:()=>this.stop(owner),activeVoices:()=>[...this.voices].filter(voice=>voice.owner===owner).length};
 }
 click(){this.play(this.ui,"ui-click","click",1);}
 notification(kind:NotificationKind){
   if(!this.unlocked||this.hidden||!this.mix.master||!this.mix.notification)return;
   const graph=this.value;if(!graph||graph.context.state!=="running")return;
   const entry=NOTIFICATION_SOUNDS[kind],priority=kind==="invite"?3:kind==="friend"?2:1,now=graph.context.currentTime;
   // Coalesce closely spaced equal/lower-priority events, but allow invitations to supersede them.
   if(now-this.lastNotificationAt<.5&&priority<=this.lastNotificationPriority)return;
   this.lastNotificationAt=now;this.lastNotificationPriority=priority;
   this.stop(this.social);
   const buffer=entry.sample?this.notificationBuffers.get(entry.sample):undefined;
   if(buffer&&this.playNotificationBuffer(graph,buffer,priority))return;
   if(entry.sample)this.loadNotificationBuffer(graph,entry.sample);
   this.play(this.social,entry.fallback,"notification",1);
 }
 private loadNotificationBuffer(graph:Graph,url:string){
   if(this.notificationLoads.has(url))return;
   this.notificationLoads.add(url);
   void fetch(url).then(response=>{if(!response.ok)throw Error("Notification sample unavailable");return response.arrayBuffer();})
     .then(data=>graph.context.decodeAudioData(data))
     .then(decoded=>{if(this.value===graph)this.notificationBuffers.set(url,decoded);})
     .catch(()=>{/* procedural fallback remains available */});
 }
 private playNotificationBuffer(graph:Graph,buffer:AudioBuffer,priority:number){
   if(this.voices.size>=MAX_EFFECT_VOICES)return false;
   const source=graph.context.createBufferSource();
   let done=false;
   const voice:Voice={owner:this.social,group:"notification",bus:"notification",priority,stop:()=>{
     if(done)return;done=true;this.voices.delete(voice);source.onended=null;
     try{source.stop();}catch{/* ended */}try{source.disconnect();}catch{/* disconnected */}
   }};
   try{source.buffer=buffer;source.connect(graph.buses.notification);source.onended=()=>voice.stop();this.voices.add(voice);source.start();return true;}
   catch{voice.stop();return false;}
 }
 private stop(owner:symbol,group?:string){for(const voice of [...this.voices])if(voice.owner===owner&&(group===undefined||voice.group===group))voice.stop();}
 private noiseBuffer(graph:Graph){
   if(graph.noise)return graph.noise;
   const buffer=graph.context.createBuffer(1,Math.ceil(graph.context.sampleRate),graph.context.sampleRate),samples=buffer.getChannelData(0);
   let seed=0x9e3779b9;for(let i=0;i<samples.length;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;samples[i]=seed/2147483648-1;}
   graph.noise=buffer;return buffer;
 }
 private play(owner:symbol,name:SoundName,group:string,rate:number):CueStatus{
   const profile=SOUND_LIBRARY[name];if(!profile)return "unavailable";
   if(!this.unlocked)return "autoplay locked";
   if(this.hidden)return "hidden";
   if(!this.mix.master||!this.mix[profile.bus])return "muted";
   const graph=this.value;if(!graph||graph.context.state!=="running")return "unavailable"; // do not queue stale sounds behind autoplay
   if(this.voices.size>=MAX_EFFECT_VOICES){
     const lowest=[...this.voices].sort((a,b)=>a.priority-b.priority)[0];
     if(!lowest||lowest.priority>profile.priority)return "voice limit";
     lowest.stop();
   }
   const ctx=graph.context,speed=Number.isFinite(rate)?Math.max(.25,Math.min(4,rate)):1;
   const sources:AudioScheduledSourceNode[]=[],nodes:AudioNode[]=[];
   let remaining=0,finished=false;
   const voice:Voice={owner,group,bus:profile.bus,priority:profile.priority,stop:()=>{
     if(finished)return;finished=true;this.voices.delete(voice);
     for(const source of sources){source.onended=null;try{source.stop();}catch{/* already ended */}}
     for(const node of nodes){try{node.disconnect();}catch{/* disconnected */}}
   }};
   try{
     this.voices.add(voice);
     const start=ctx.currentTime;
     for(const layer of profile.layers as readonly Tone[]){
       const at=start+(layer.at??0)/speed,length=layer.length/speed,attack=Math.min(length*.5,(layer.attack??.006)/speed);
       const source=layer.wave==="noise"?ctx.createBufferSource():ctx.createOscillator();
       sources.push(source);nodes.push(source);remaining++;
       const gain=ctx.createGain();nodes.push(gain);
       if(layer.wave==="noise"){
         const sample=source as AudioBufferSourceNode;sample.buffer=this.noiseBuffer(graph);sample.loop=true;sample.playbackRate.value=speed;
         const filter=ctx.createBiquadFilter();nodes.push(filter);filter.type="lowpass";filter.frequency.value=layer.filter??2000;
         sample.connect(filter);filter.connect(gain);
       }else{
         const oscillator=source as OscillatorNode;oscillator.type=layer.wave;oscillator.frequency.setValueAtTime(layer.from,at);oscillator.frequency.exponentialRampToValueAtTime(layer.to,at+length);oscillator.connect(gain);
       }
       gain.gain.setValueAtTime(.0001,at);gain.gain.exponentialRampToValueAtTime(layer.gain,at+attack);gain.gain.exponentialRampToValueAtTime(.0001,at+length);gain.connect(graph.buses[profile.bus]);
       source.onended=()=>{if(--remaining===0)voice.stop();};
       source.start(at);source.stop(at+length+.015);
     }
   }catch{voice.stop();return "failed";}
   return "played";
 }
 dispose(){
   for(const voice of [...this.voices])voice.stop();
   const graph=this.value;this.value=null;this.unlocked=false;this.hidden=false;this.unlockListeners.clear();this.notificationBuffers.clear();this.notificationLoads.clear();this.lastNotificationAt=-Infinity;this.lastNotificationPriority=0;
   if(graph)this.releaseGraph(graph);
 }
}

