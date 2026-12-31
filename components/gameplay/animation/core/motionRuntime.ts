import {reportPresentation,type PresentationObserver} from "./observation";
import {GameplayFocusLeases,type GameplayFocusLevel} from "../../gameplayFocusState";
import {VisibilityLeases} from "./visibilityLeases";
import type {PresentationAudio} from "../../../application/audio/AudioMixer";
import type {SoundName,TimedCue} from "../../../application/audio/soundLibrary";
import {AnimationScheduler,playbackRate,type SchedulingPolicy,type SettlementReason} from "./scheduler";
export type PresentationResources={own:(cleanup:()=>void)=>void;hide:(element:Element|null|undefined,attribute?:string,value?:string)=>()=>void;focus:(level:GameplayFocusLevel)=>()=>void};
export type MotionTask={cues?:readonly TimedCue[];cueKey?:string;id:string;resource:string;resources?:readonly string[];policy?:SchedulingPolicy;blocking?:boolean;focus?:GameplayFocusLevel;acquire?:(scope:PresentationResources)=>void|(()=>void);duration:number|null;delay?:number;essential?:boolean;protected?:boolean;onFrame:(progress:number)=>void;onSettle?:(reason:SettlementReason)=>void};
export type PresentationCancel=(reason?:"cancelled"|"skipped")=>void;
export type MotionDriver={now:()=>number;request:(callback:(now:number)=>void)=>number;cancel:(id:number)=>void;timeout:(callback:()=>void,ms:number)=>number;clearTimeout:(id:number)=>void};
const browserDriver:MotionDriver={now:()=>performance.now(),request:callback=>window.requestAnimationFrame(callback),cancel:id=>window.cancelAnimationFrame(id),timeout:(callback,ms)=>window.setTimeout(callback,ms),clearTimeout:id=>window.clearTimeout(id)};
/** Single battlefield clock, resource scheduler, focus and settlement boundary. */
export class MotionRuntime{
  private readonly visibility=new VisibilityLeases();
  private readonly focus=new GameplayFocusLeases(()=>this.changed());
  private readonly scheduler=new AnimationScheduler<MotionTask>();
  private frame:number|null=null;
  private watchdog:number|null=null;
  private watchdogAt=Infinity;
  private paused=false;
  private rate=1;
  private heard=new Set<string>();
  private stopAudio(group?:string){
    const voices=this.observe?this.audio?.activeVoices?.():undefined;
    try{if(group===undefined)this.audio?.stopAll();else this.audio?.stop(group);}catch{/* audio cannot prevent resource cleanup */}
    if(this.observe&&voices&&voices!==this.audio?.activeVoices?.())reportPresentation(this.observe,{
      source:"audio",label:group??"Battlefield cues",status:"stopped",detail:{remaining:this.audio?.activeVoices?.()??0},
    });
  }
  private mutation=0;
  private drawing=false;
  private serial=0;
  nextId(prefix:string){return prefix+":"+ ++this.serial;}
  private blockers=new Set<symbol>();
  private settledKeys=new Set<string>();
  private listeners=new Set<()=>void>();
  constructor(private readonly driver:MotionDriver=browserDriver,private readonly audio?:PresentationAudio,private readonly observe?:PresentationObserver){}
  stopCues(){this.stopAudio();}
  inspect(){
    return {active:this.scheduler.frames().length,queued:this.scheduler.pendingCount,blocking:this.blockers.size,focus:this.focus.opacity,rate:this.rate,paused:this.paused,audioVoices:this.audio?.activeVoices?.()??0};
  }
  playCue(sound:SoundName,key:string,group=key){
    if(this.paused||this.heard.has(key))return;
    this.heard.add(key);if(this.heard.size>1024)this.heard.delete(this.heard.values().next().value!);
    if(!this.audio&&this.observe)reportPresentation(this.observe,{source:"audio",label:sound,status:"no mixer",detail:{group,rate:this.rate}});
    try{this.audio?.play(sound,group,this.rate);}catch{
      if(this.observe)reportPresentation(this.observe,{source:"audio",label:sound,status:"failed",detail:{group,rate:this.rate}});
    }
  }
  readonly subscribeBlocking=(listener:()=>void)=>this.subscribe(listener);
  readonly readBlocking=()=>this.blocking;
  isSettled(key:string){return this.settledKeys.has(key);}
  settle(key:string){if(this.settledKeys.has(key))return;this.settledKeys.add(key);if(this.settledKeys.size>128)this.settledKeys.delete(this.settledKeys.values().next().value!);this.changed();}
  get focusOpacity(){return this.focus.opacity;}
  get blocking(){return this.blockers.size>0;}
  /** Retain the gameplay barrier across a cancelled/restarted visual task. */
  acquireBlocking(){const token=Symbol("retained-presentation");this.update(()=>{this.blockers.add(token);});return ()=>{if(this.blockers.has(token))this.update(()=>{this.blockers.delete(token);});};}
  get active(){return this.scheduler.active;}
  subscribe(listener:()=>void){this.listeners.add(listener);return()=>{this.listeners.delete(listener);};}
  private changed(){if(!this.mutation)this.publish();}
  private publish(){for(const listener of [...this.listeners]){try{listener();}catch{/* retired observer */}}}
  private stop(){if(this.frame!==null)this.driver.cancel(this.frame);if(this.watchdog!==null)this.driver.clearTimeout(this.watchdog);this.frame=this.watchdog=null;this.watchdogAt=Infinity;}
  private update(fn:()=>void){
    this.mutation++;
    try{fn();}
    finally{if(--this.mutation===0){this.arm();this.publish();}}
  }
  private draw(){
    if(this.drawing)return;
    this.drawing=true;
    try{
      const drawn=new Set<string>();
      // A renderer may settle another task or activate a queued retained scene.
      // Draw newly activated jobs in this pass, never repaint a job recursively.
      for(let pass=0;pass<32;pass++){
        const frames=this.scheduler.frames().filter(frame=>!drawn.has(frame.id));if(!frames.length)break;
        for(const frame of frames){
          if(!this.scheduler.isActive(frame.id))continue;drawn.add(frame.id);
          try{frame.payload.onFrame(frame.progress);}catch{this.scheduler.finish(frame.id,"failed");}
        }
      }
    }finally{this.drawing=false;}
  }
  private tick=(now:number)=>{this.frame=null;this.update(()=>{this.scheduler.advance(now);this.draw();});};
  private arm(){
    if(!this.scheduler.hasTimedWork||this.paused){this.stop();return;}
    if(this.frame===null)this.frame=this.driver.request(this.tick);
    // Keep an existing watchdog when it will wake no later than necessary.
    // A regular animation frame should not allocate and cancel another timer.
    const delay=Math.ceil(this.scheduler.remainingMs+180),deadline=this.driver.now()+delay;
    if(this.watchdog!==null&&this.watchdogAt<=deadline+2)return;
    if(this.watchdog!==null)this.driver.clearTimeout(this.watchdog);
    this.watchdogAt=deadline;
    this.watchdog=this.driver.timeout(()=>{this.watchdog=null;this.watchdogAt=Infinity;this.update(()=>{this.scheduler.advance(this.driver.now());this.draw();});},delay);
  }
  configure(rate:number,paused:boolean){this.update(()=>{const now=this.driver.now(),nextRate=playbackRate(rate);if(paused||nextRate!==this.rate)this.stopAudio();this.scheduler.setRate(nextRate,now);this.scheduler.setPaused(paused,now);this.rate=nextRate;this.paused=paused;this.draw();});}
  schedule(task:MotionTask):PresentationCancel{
    const token=Symbol(task.id),audioGroup=this.nextId("sound:"+task.id),cleanups:(()=>void)[]=[];
    let started=false,finished=false,nextCue=0;
    const queuedAt=this.observe?this.driver.now():0;
    let startedAt=queuedAt;
    if(this.observe)reportPresentation(this.observe,{source:"motion",label:task.id,status:"scheduled",detail:{resource:task.resource,duration:task.duration,delay:task.delay??0,blocking:Boolean(task.blocking)}});
    const cues=task.duration===null?[]:[...(task.cues??[])].filter(cue=>Number.isFinite(cue.at)&&cue.at>=0&&cue.at<task.duration!).sort((a,b)=>a.at-b.at);
    const own=(cleanup:()=>void)=>{if(finished){cleanup();return;}cleanups.push(cleanup);};
    const scope:PresentationResources={own,hide:(element,attribute,value)=>{const release=this.visibility.acquire(element,attribute,value);own(release);return release;},focus:level=>{const release=this.focus.acquire(task.id,level);own(release);return release;}};
    const payload={...task,onFrame:(progress:number)=>{
      if(finished||started&&task.duration===null)return;
      if(!started&&this.scheduler.isStarted(task.id)){
        started=true;
        if(this.observe){
          startedAt=this.driver.now();
          reportPresentation(this.observe,{source:"motion",label:task.id,status:"started",elapsedMs:Math.round(startedAt-queuedAt),detail:{resource:task.resource}});
        }
        if(task.focus)scope.focus(task.focus);const release=task.acquire?.(scope);if(release)own(release);
      }
      if(!finished&&(started||!task.acquire&&!task.focus))task.onFrame(progress);
      if(!finished&&started&&!this.paused&&task.duration!==null){
        const elapsed=progress*task.duration;
        while(nextCue<cues.length&&cues[nextCue].at<=elapsed){const cue=cues[nextCue++];if(elapsed-cue.at<=250)this.playCue(cue.sound,(task.cueKey??task.id)+":"+(cue.key??cue.sound+":"+cue.at),audioGroup);}
      }
    }};
    this.update(()=>{
      this.scheduler.advance(this.driver.now());if(task.blocking&&task.duration!==null)this.blockers.add(token);
      const accepted=this.scheduler.add({...task,payload,settle:reason=>{
        if(finished)return;finished=true;this.blockers.delete(token);
        if(reason!=="complete")this.stopAudio(audioGroup);
        const releases=cleanups.length;
        let errors=0;
        for(const cleanup of cleanups.splice(0).reverse()){try{cleanup();}catch{errors++;}}
        try{task.onSettle?.(reason);}catch{errors++;}
        if(this.observe)reportPresentation(this.observe,{source:"motion",label:task.id,status:reason,elapsedMs:Math.round(this.driver.now()-startedAt),
          detail:{resource:task.resource,started,cleanups:releases,errors}});
      }});
      if(accepted)this.draw();
    });
    return (reason="cancelled")=>{if(!finished)this.update(()=>{this.scheduler.finish(task.id,reason);this.draw();});};
  }
  cancelResource(resource:string){this.update(()=>{this.scheduler.cancelResource(resource);this.draw();});}
  cancelAll(reason?:string){
    this.update(()=>{this.scheduler.cancelAll();this.visibility.clear();this.focus.clear();this.stopAudio();});
    if(this.observe)reportPresentation(this.observe,{source:"environment",label:reason??"Battlefield cleanup",status:"cleared",detail:this.inspect()});
  }
}
