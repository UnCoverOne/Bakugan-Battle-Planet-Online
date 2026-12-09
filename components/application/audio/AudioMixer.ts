import {normalizeAppSettings} from "../../../lib/settings-preferences";
import {SOUND_LIBRARY,type SoundBus,type SoundName,type Tone} from "./soundLibrary";

export type PresentationAudio={play:(name:SoundName,group:string,rate:number)=>void;stop:(group:string)=>void;stopAll:()=>void};
export const SILENT_AUDIO:PresentationAudio={play:()=>{},stop:()=>{},stopAll:()=>{}};
type Bus=SoundBus|"music";
type Mix=Record<Bus|"master",number>;
type Graph={context:AudioContext;master:GainNode;buses:Record<Bus,GainNode>;noise:AudioBuffer|null};
type Voice={owner:symbol;group:string;bus:SoundBus;priority:number;stop:()=>void};
const buses:Bus[]=["interface","battlefield","sequence","alert","music"];
export const MAX_EFFECT_VOICES=12;
export function audioMix(settings:unknown):Mix{
 const s=normalizeAppSettings(settings),game=s.gameSoundsEnabled?(s.gameSoundVolume??55)/100:0;
 return {master:(s.masterVolume??100)/100,interface:s.uiSoundsEnabled?(s.uiSoundVolume??70)/100:0,battlefield:game,sequence:game,alert:game,music:s.musicEnabled===false?0:1};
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
 constructor(settings:unknown,private readonly createContext:()=>AudioContext|null=browserContext){this.mix=audioMix(settings);}
 graph():Graph|null{
   if(this.value?.context.state==="closed")this.value=null;
   if(this.value)return this.value;
   let context:AudioContext|null=null;
   try{
     context=this.createContext();if(!context)return null;
     const master=context.createGain(),channels={} as Record<Bus,GainNode>;
     master.gain.value=this.mix.master;master.connect(context.destination);
     for(const bus of buses){const gain=context.createGain();gain.gain.value=this.mix[bus];gain.connect(master);channels[bus]=gain;}
     this.value={context,master,buses:channels,noise:null};return this.value;
   }catch{if(context)void context.close().catch(()=>{});return null;}
 }
 configure(settings:unknown){
   this.mix=audioMix(settings);
   const graph=this.value;
   if(graph){const now=graph.context.currentTime;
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
   this.unlocked=true;this.resume();
   for(const listener of [...this.unlockListeners]){try{listener();}catch{/* optional transport */}}
 }
 setHidden(hidden:boolean){
   this.hidden=hidden;
   if(hidden){for(const voice of [...this.voices])voice.stop();}
   else this.resume();
 }
 createScope():PresentationAudio{
   const owner=Symbol("battlefield");
   return {play:(name,group,rate)=>this.play(owner,name,group,rate),stop:group=>this.stop(owner,group),stopAll:()=>this.stop(owner)};
 }
 click(){this.play(this.ui,"ui-click","click",1);}
 private stop(owner:symbol,group?:string){for(const voice of [...this.voices])if(voice.owner===owner&&(group===undefined||voice.group===group))voice.stop();}
 private noiseBuffer(graph:Graph){
   if(graph.noise)return graph.noise;
   const buffer=graph.context.createBuffer(1,Math.ceil(graph.context.sampleRate),graph.context.sampleRate),samples=buffer.getChannelData(0);
   let seed=0x9e3779b9;for(let i=0;i<samples.length;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;samples[i]=seed/2147483648-1;}
   graph.noise=buffer;return buffer;
 }
 private play(owner:symbol,name:SoundName,group:string,rate:number){
   const profile=SOUND_LIBRARY[name];if(!profile||!this.unlocked||this.hidden||!this.mix.master||!this.mix[profile.bus])return;
   const graph=this.value;if(!graph||graph.context.state!=="running")return; // do not queue stale sounds behind autoplay
   if(this.voices.size>=MAX_EFFECT_VOICES){
     const lowest=[...this.voices].sort((a,b)=>a.priority-b.priority)[0];
     if(!lowest||lowest.priority>profile.priority)return;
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
       let source:AudioScheduledSourceNode;
       if(layer.wave==="noise"){
         const sample=ctx.createBufferSource();sample.buffer=this.noiseBuffer(graph);sample.loop=true;sample.playbackRate.value=speed;source=sample;
         const filter=ctx.createBiquadFilter();filter.type="lowpass";filter.frequency.value=layer.filter??2000;source.connect(filter);nodes.push(filter);
         const gain=ctx.createGain();filter.connect(gain);nodes.push(gain);
         gain.gain.setValueAtTime(.0001,at);gain.gain.exponentialRampToValueAtTime(layer.gain,at+attack);gain.gain.exponentialRampToValueAtTime(.0001,at+length);gain.connect(graph.buses[profile.bus]);
       }else{
         const oscillator=ctx.createOscillator();oscillator.type=layer.wave;oscillator.frequency.setValueAtTime(layer.from,at);oscillator.frequency.exponentialRampToValueAtTime(layer.to,at+length);source=oscillator;
         const gain=ctx.createGain();nodes.push(gain);source.connect(gain);gain.connect(graph.buses[profile.bus]);
         gain.gain.setValueAtTime(.0001,at);gain.gain.exponentialRampToValueAtTime(layer.gain,at+attack);gain.gain.exponentialRampToValueAtTime(.0001,at+length);
       }
       sources.push(source);nodes.push(source);remaining++;
       source.onended=()=>{if(--remaining===0)voice.stop();};
       source.start(at);source.stop(at+length+.015);
     }
   }catch{voice.stop();}
 }
 dispose(){
   for(const voice of [...this.voices])voice.stop();
   const graph=this.value;this.value=null;this.unlocked=false;this.hidden=false;
   if(graph){for(const bus of buses)graph.buses[bus].disconnect();graph.master.disconnect();if(graph.context.state!=="closed")void graph.context.close().catch(()=>{});}
 }
}
