/** Deterministic, renderer-agnostic motion clock. A job owns a resource until
 * it settles, and settlement is exactly-once even when its renderer fails. */
export type SettlementReason="complete"|"superseded"|"cancelled"|"budget";
export type SchedulingPolicy="parallel"|"sequential"|"replace";
export type AnimationJob<T>={id:string;resource:string;resources?:readonly string[];policy?:SchedulingPolicy;duration:number;delay?:number;essential?:boolean;payload:T;settle:(reason:SettlementReason)=>void};
type Active<T>=AnimationJob<T>&{start:number};
export type AnimationFrame<T>={id:string;payload:T;progress:number};
export const MAX_ACTIVE_ANIMATIONS=16;
export function playbackRate(value:number){return Number.isFinite(value)?Math.max(.25,Math.min(4,value)):1;}
export class AnimationScheduler<T>{
  private jobs=new Map<string,Active<T>>();
  private seen=new Set<string>();
  private pending=new Map<string,AnimationJob<T>>();
  private cancelling=false;
  private keys(job:AnimationJob<T>){return new Set([job.resource,...(job.resources??[])]);}
  private conflicts(a:AnimationJob<T>,b:AnimationJob<T>){const keys=this.keys(a);return [...this.keys(b)].some(key=>keys.has(key));}
  private drain(){if(this.cancelling)return;for(const job of [...this.pending.values()]){if(this.jobs.size>=this.maxActive)break;if([...this.jobs.values()].some(active=>this.conflicts(active,job)))continue;this.pending.delete(job.id);this.jobs.set(job.id,{...job,start:this.elapsed+Math.max(0,Number.isFinite(job.delay)?job.delay!:0)});}}
  private elapsed=0;
  private last:number|null=null;
  private rate=1;
  private paused=false;
  constructor(private readonly maxActive=MAX_ACTIVE_ANIMATIONS){}
  advance(now:number){
    if(this.last!==null&&!this.paused)this.elapsed+=Math.max(0,now-this.last)*this.rate;
    this.last=this.last===null?now:Math.max(this.last,now);
    for(const job of [...this.jobs.values()])if(this.elapsed>=job.start+job.duration)this.finish(job.id,"complete");
  }
  setRate(rate:number,now:number){this.advance(now);this.rate=playbackRate(rate);}
  setPaused(paused:boolean,now:number){this.advance(now);this.paused=paused;}
  add(job:AnimationJob<T>){
    if(this.jobs.has(job.id)||this.pending.has(job.id)||this.seen.has(job.id)) {job.settle("cancelled");return false;}
    this.seen.add(job.id);
    if(this.seen.size>512)this.seen.delete(this.seen.values().next().value!);
    if(!Number.isFinite(job.duration)||job.duration<=0||this.cancelling){job.settle("cancelled");return false;}
    const conflicts=[...this.jobs.values()].filter(active=>this.conflicts(active,job));
    if(job.policy==="sequential"&&(conflicts.length||this.jobs.size>=this.maxActive)){if(this.pending.size>=this.maxActive){job.settle("budget");return false;}this.pending.set(job.id,job);return true;}
    if(job.policy==="parallel"&&conflicts.length){job.settle("budget");return false;}
    this.cancelling=true;
    try{for(const active of conflicts)this.finish(active.id,"superseded");}finally{this.cancelling=false;}
    if(job.essential&&this.jobs.size>=this.maxActive){
      const expendable=[...this.jobs.values()].find(active=>!active.essential);
      if(expendable)this.finish(expendable.id,"budget");
    }
    if(this.jobs.size>=this.maxActive||!Number.isFinite(job.duration)||job.duration<=0){job.settle("budget");return false;}
    this.jobs.set(job.id,{...job,start:this.elapsed+Math.max(0,job.delay??0)});this.drain();return true;
  }
  finish(id:string,reason:SettlementReason){
    const job=this.jobs.get(id)??this.pending.get(id);if(!job)return;
    this.jobs.delete(id);this.pending.delete(id);try{job.settle(reason);}finally{this.drain();}
  }
  cancelResource(resource:string){this.cancelling=true;try{for(const job of [...this.jobs.values(),...this.pending.values()])if(this.keys(job).has(resource))this.finish(job.id,"cancelled");}finally{this.cancelling=false;this.drain();}}
  cancelAll(){this.cancelling=true;try{for(const id of [...this.jobs.keys(),...this.pending.keys()])this.finish(id,"cancelled");}finally{this.cancelling=false;}}
  reset(now:number){this.cancelAll();this.seen.clear();this.elapsed=0;this.last=now;}
  frames():AnimationFrame<T>[]{
    return [...this.jobs.values()].filter(job=>this.elapsed>=job.start).map(job=>({id:job.id,payload:job.payload,progress:Math.max(0,Math.min(1,(this.elapsed-job.start)/job.duration))}));
  }
  get active(){return this.jobs.size>0||this.pending.size>0;}
  get pendingCount(){return this.pending.size;}
  get remainingMs(){return Math.max(0,...[...this.jobs.values()].map(job=>job.start+job.duration-this.elapsed))/this.rate;}
}
