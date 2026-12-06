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
