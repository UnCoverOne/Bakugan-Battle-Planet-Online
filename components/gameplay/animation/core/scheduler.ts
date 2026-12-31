/** Deterministic logical clock and exclusive semantic resource scheduler. */
export type SettlementReason="complete"|"superseded"|"cancelled"|"skipped"|"failed"|"budget";
export type SchedulingPolicy="parallel"|"sequential"|"replace";
export type AnimationJob<T>={id:string;resource:string;resources?:readonly string[];policy?:SchedulingPolicy;duration:number|null;delay?:number;essential?:boolean;protected?:boolean;payload:T;settle:(reason:SettlementReason)=>void};
type Active<T>=AnimationJob<T>&{start:number};
export type AnimationFrame<T>={id:string;payload:T;progress:number};
export const MAX_ACTIVE_ANIMATIONS=16;
export function playbackRate(value:number){return Number.isFinite(value)?Math.max(.25,Math.min(4,value)):1;}
export class AnimationScheduler<T>{
  private jobs=new Map<string,Active<T>>();
  private pending=new Map<string,AnimationJob<T>>();
  private seen=new Set<string>();
  private elapsed=0;
  private last:number|null=null;
  private rate=1;
  private paused=false;
  private mutation=0;
  private cancellationDepth=0;
  constructor(private readonly maxActive=MAX_ACTIVE_ANIMATIONS){}
  private keys(job:AnimationJob<T>){return new Set([job.resource,...(job.resources??[])]);}
  private conflicts(a:AnimationJob<T>,b:AnimationJob<T>){const keys=this.keys(a);return [...this.keys(b)].some(key=>keys.has(key));}
  private notify(job:AnimationJob<T>,reason:SettlementReason){try{job.settle(reason);}catch{/* one renderer cannot prevent other cleanup */}}
  private start(job:AnimationJob<T>){this.jobs.set(job.id,{...job,start:this.elapsed+(job.duration===null?0:Math.max(0,Number.isFinite(job.delay)?job.delay!:0))});}
  private drain(){
    if(this.mutation||this.cancellationDepth)return;
    const earlier:AnimationJob<T>[]=[];
    for(const job of [...this.pending.values()]){
      if(this.jobs.size>=this.maxActive)break;
      if([...this.jobs.values(),...earlier].some(active=>this.conflicts(active,job))){earlier.push(job);continue;}
      this.pending.delete(job.id);this.start(job);
    }
  }
  private transaction<R>(fn:()=>R):R{this.mutation++;try{return fn();}finally{this.mutation--;this.drain();}}
  advance(now:number){
    if(!Number.isFinite(now))return;
    if(this.last!==null&&!this.paused)this.elapsed+=Math.max(0,now-this.last)*this.rate;
    this.last=this.last===null?now:Math.max(this.last,now);
    this.transaction(()=>{for(const job of [...this.jobs.values()])if(job.duration!==null&&this.elapsed>=job.start+job.duration)this.finish(job.id,"complete");});
  }
  setRate(rate:number,now:number){this.advance(now);this.rate=playbackRate(rate);}
  setPaused(paused:boolean,now:number){this.advance(now);this.paused=paused;}
  add(job:AnimationJob<T>){
    if(this.cancellationDepth||this.jobs.has(job.id)||this.pending.has(job.id)||this.seen.has(job.id)){this.notify(job,"cancelled");return false;}
    if(job.duration!==null&&(!Number.isFinite(job.duration)||job.duration<=0)){this.notify(job,"budget");return false;}
    this.seen.add(job.id);if(this.seen.size>512)this.seen.delete(this.seen.values().next().value!);
    return this.transaction(()=>{
      const policy=job.policy??"replace",active=[...this.jobs.values()].filter(other=>this.conflicts(other,job)),queued=[...this.pending.values()].filter(other=>this.conflicts(other,job));
      if(!job.protected&&policy!=="sequential"&&[...active,...queued].some(other=>other.protected)){
        this.notify(job,"superseded");return false;
      }
      if(policy==="sequential"&&(active.length||queued.length||this.jobs.size>=this.maxActive)){
        if(this.pending.size>=this.maxActive){this.notify(job,"budget");return false;}
        this.pending.set(job.id,job);return true;
      }
      if(policy==="parallel"&&(active.length||queued.length)){this.notify(job,"budget");return false;}
      if(policy==="replace"){
        // Reserve the transaction against reentrant submissions from retired renderers.
        this.cancellationDepth++;
        try{for(const other of [...active,...queued])this.finish(other.id,"superseded");}finally{this.cancellationDepth--;}
      }
      if(job.essential&&this.jobs.size>=this.maxActive){
        const expendable=[...this.jobs.values()].find(other=>!other.essential&&!other.protected)??(job.protected?[...this.jobs.values()].find(other=>!other.protected):undefined);
        if(expendable){this.cancellationDepth++;try{this.finish(expendable.id,"budget");}finally{this.cancellationDepth--;}}
      }
      if(this.jobs.size>=this.maxActive){this.notify(job,"budget");return false;}
      this.start(job);return true;
    });
  }
  finish(id:string,reason:SettlementReason){
    const job=this.jobs.get(id)??this.pending.get(id);if(!job)return;
    this.jobs.delete(id);this.pending.delete(id);this.notify(job,reason);this.drain();
  }
  cancelResource(resource:string){this.transaction(()=>{this.cancellationDepth++;try{for(const job of [...this.jobs.values(),...this.pending.values()])if(this.keys(job).has(resource))this.finish(job.id,"cancelled");}finally{this.cancellationDepth--;}});}
  cancelAll(){this.transaction(()=>{this.cancellationDepth++;try{for(const id of [...this.jobs.keys(),...this.pending.keys()])this.finish(id,"cancelled");}finally{this.cancellationDepth--;}});}
  reset(now:number){this.cancelAll();this.seen.clear();this.elapsed=0;this.last=now;}
  frames():AnimationFrame<T>[]{
    return [...this.jobs.values()].map(job=>({id:job.id,payload:job.payload,progress:job.duration===null?0:Math.max(0,Math.min(1,(this.elapsed-job.start)/job.duration))}));
  }
  isActive(id:string){return this.jobs.has(id);}
  isStarted(id:string){const job=this.jobs.get(id);return !!job&&this.elapsed>=job.start;}
  get active(){return this.jobs.size>0||this.pending.size>0;}
  get pendingCount(){return this.pending.size;}
  get hasTimedWork(){return [...this.jobs.values()].some(job=>job.duration!==null);}
  get remainingMs(){return Math.max(0,...[...this.jobs.values()].flatMap(job=>job.duration===null?[]:[job.start+job.duration-this.elapsed]))/this.rate;}
}
