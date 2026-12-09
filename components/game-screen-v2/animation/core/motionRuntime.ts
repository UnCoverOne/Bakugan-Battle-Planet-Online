import {AnimationScheduler,type SchedulingPolicy,type SettlementReason} from "./scheduler";
export type MotionTask={id:string;resource:string;resources?:readonly string[];policy?:SchedulingPolicy;blocking?:boolean;duration:number;delay?:number;essential?:boolean;onFrame:(progress:number)=>void;onSettle?:(reason:SettlementReason)=>void};
export type MotionDriver={now:()=>number;request:(callback:(now:number)=>void)=>number;cancel:(id:number)=>void;timeout:(callback:()=>void,ms:number)=>number;clearTimeout:(id:number)=>void};
const browserDriver:MotionDriver={now:()=>performance.now(),request:callback=>window.requestAnimationFrame(callback),cancel:id=>window.cancelAnimationFrame(id),timeout:(callback,ms)=>window.setTimeout(callback,ms),clearTimeout:id=>window.clearTimeout(id)};
/** Single battlefield clock; renderers cannot own completion timers. */
export class MotionRuntime{
  private readonly scheduler=new AnimationScheduler<MotionTask>();
  private frame:number|null=null;
  private watchdog:number|null=null;
  private paused=false;
  private blockers=new Set<string>();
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
    if(task.blocking)this.blockers.add(task.id);
    const accepted=this.scheduler.add({...task,payload:task,settle:reason=>{this.blockers.delete(task.id);try{task.onSettle?.(reason);}catch{/* retired renderer */}}});
    if(accepted)this.draw();else this.publish();this.arm();return ()=>{this.scheduler.finish(task.id,"cancelled");this.publish();this.arm();};
  }
  cancelResource(resource:string){this.scheduler.cancelResource(resource);this.publish();this.arm();}
  cancelAll(){this.scheduler.cancelAll();this.stop();this.publish();}
  get active(){return this.scheduler.active;}
}
