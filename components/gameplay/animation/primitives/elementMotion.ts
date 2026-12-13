import type {MotionRuntime} from "../core/motionRuntime";
/** WAAPI supplies interpolation only; the shared runtime controls time. */
export function animateElement(runtime:MotionRuntime,element:HTMLElement,id:string,resource:string,frames:Keyframe[],duration:number,onSettle?:()=>void){
  if(typeof element.animate!=="function"){onSettle?.();return ()=>undefined;}
  const animation=element.animate(frames,{duration,easing:"cubic-bezier(.2,.8,.2,1)",fill:"both"});
  animation.pause();animation.currentTime=0;
  return runtime.schedule({id,resource,duration,onFrame:progress=>{animation.currentTime=progress*duration;},onSettle:()=>{animation.cancel();onSettle?.();}});
}
export function unitProgress(elapsed:number,duration:number){return Math.max(0,Math.min(1,elapsed/Math.max(1,duration)));}
export function easeInOut(progress:number){return progress<.5?2*progress*progress:1-Math.pow(-2*progress+2,2)/2;}

export const motionTime = {
  immediate:100, fast:150, settle:180, reflow:200, panel:240, highlight:300,
  shuffle:350, fusion:450, reverseFusion:350,
} as const;

export type Accent = {
  target:Element;
  frames:Keyframe[];
  duration:number;
  delay?:number;
  easing?:string;
  mount?:()=>()=>void;
};

/** One scheduler slot per update, even for a whole hand. No playback clock,
 * blocking lease or sound of its own. Always leave the committed UI intact. */
export function playAccents(runtime:MotionRuntime,items:Accent[],resource:string){
  const tracks:{animation:Animation;end:number}[]=[];
  const release=()=>{
    for(const track of tracks)track.animation.cancel();
  };
  if(!items.length)return;
  const duration=Math.max(...items.map(item=>item.duration+(item.delay??0)));
  return runtime.schedule({
    id:runtime.nextId(resource),resource,duration,
    acquire:scope=>{
      scope.own(release);
      for(const {target,frames,duration,delay=0,mount,easing="cubic-bezier(.2,.8,.2,1)"} of items){
        if(mount)scope.own(mount());
        if(!target.isConnected||typeof target.animate!=="function")continue;
        const animation=target.animate(frames,{duration,delay,easing,fill:"backwards"});
        tracks.push({animation,end:duration+delay});
        animation.pause();
        animation.currentTime=0;
      }
    },
    onFrame:progress=>{
      for(const {animation,end} of tracks)animation.currentTime=Math.min(end,duration*progress);
    },
  });
}
