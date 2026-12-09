import {GameplayFocusLeases,type GameplayFocusLevel} from "../../gameplayFocusState";
import {VisibilityLeases} from "./visibilityLeases";
import {AnimationScheduler,type SchedulingPolicy,type SettlementReason} from "./scheduler";
export type MotionTask={id:string;resource:string;resources?:readonly string[];policy?:SchedulingPolicy;blocking?:boolean;focus?:GameplayFocusLevel;acquire?:(scope:PresentationResources)=>void|(()=>void);duration:number;delay?:number;essential?:boolean;onFrame:(progress:number)=>void;onSettle?:(reason:SettlementReason)=>void};
export type PresentationResources={own:(cleanup:()=>void)=>void;hide:(element:Element|null)=>void};
export type MotionDriver={now:()=>number;request:(callback:(now:number)=>void)=>number;cancel:(id:number)=>void;timeout:(callback:()=>void,ms:number)=>number;clearTimeout:(id:number)=>void};
const browserDriver:MotionDriver={now:()=>performance.now(),request:callback=>window.requestAnimationFrame(callback),cancel:id=>window.cancelAnimationFrame(id),timeout:(callback,ms)=>window.setTimeout(callback,ms),clearTimeout:id=>window.clearTimeout(id)};
/** Single battlefield clock; renderers cannot own completion timers. */
export class MotionRuntime{
  readonly visibility=new VisibilityLeases();
  readonly focus=new GameplayFocusLeases(()=>this.publish());
  private readonly scheduler=new AnimationScheduler<MotionTask>();
  private frame:number|null=null;
  private watchdog:number|null=null;
  private paused=false;
  private blockers=new Set<symbol>();
  private settledKeys=new Set<string>();
  isSettled(key:string){return this.settledKeys.has(key);}
  settle(key:string){if(this.settledKeys.has(key))return;this.settledKeys.add(key);if(this.settledKeys.size>128)this.settledKeys.delete(this.settledKeys.values().next().value!);this.publish();}
  get blocking(){return this.blockers.size>0;}
  private listeners=new Set<()=>void>();
  subscribe(listener:()=>void){this.listeners.add(listener);return()=>{this.listeners.delete(listener);};}
  private publish(){for(const listener of this.listeners){try{listener();}catch{/* retired observer */}}}
  constructor(private readonly driver:MotionDriver=browserDriver){}
  private stop(){if(this.frame!==null)this.driver.cancel(this.frame);if(this.watchdog!==null)this.driver.clearTimeout(this.watchdog);this.frame=this.watchdog=null;}
  private draw(){for(const frame of this.scheduler.frames()){try{frame.payload.onFrame(frame.progress);}catch{this.scheduler.finish(frame.id,"cancelled");}}this.publish();}
  private tick=(now:number)=>{this.frame=null;this.scheduler.advance(now);this.draw();if(this.scheduler.active&&!this.paused)this.frame=this.driver.request(this.tick);else this.stop();};
  private arm(){this.stop();if(!this.scheduler.active||this.paused)return;this.frame=this.driver.request(this.tick);this.watchdog=this.driver.timeout(()=>{this.scheduler.advance(this.driver.now());this.draw();this.arm();},Math.ceil(this.scheduler.remainingMs+180));}
  configure(rate:number,paused:boolean){const now=this.driver.now();this.scheduler.setRate(rate,now);this.scheduler.setPaused(paused,now);this.paused=paused;this.draw();this.arm();}
  schedule(task:MotionTask){
    this.scheduler.advance(this.driver.now());
    const token=Symbol(task.id);
    if(task.blocking)this.blockers.add(token);
    const cleanups:(()=>void)[]=[];
    const scope:PresentationResources={own:cleanup=>cleanups.push(cleanup),hide:element=>cleanups.push(this.visibility.acquire(element))};
    let started=false,finished=false;
    const payload={...task,onFrame:(progress:number)=>{if(!started){started=true;if(task.focus)scope.own(this.focus.acquire(task.id,task.focus));const release=task.acquire?.(scope);if(release)scope.own(release);}task.onFrame(progress);}};
    const accepted=this.scheduler.add({...task,payload,settle:reason=>{finished=true;this.blockers.delete(token);for(const cleanup of cleanups.splice(0).reverse()){try{cleanup();}catch{/* cleanup must not prevent settlement */}}try{task.onSettle?.(reason);}catch{/* retired renderer */}}});
    if(accepted)this.draw();else this.publish();this.arm();return ()=>{if(finished)return;this.scheduler.finish(task.id,"cancelled");this.publish();this.arm();};
  }
  cancelResource(resource:string){this.scheduler.cancelResource(resource);this.publish();this.arm();}
  cancelAll(){this.scheduler.cancelAll();this.visibility.clear();this.focus.clear();this.stop();this.publish();}
  get active(){return this.scheduler.active;}
}
