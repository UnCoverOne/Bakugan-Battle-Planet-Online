import type {MotionRect} from "../geometry/boardAnchors";
import type {CardMovement} from "../events/cardMovement";
import {easeInOut,unitProgress} from "./elementMotion";
export type CardFlight={movement:CardMovement;from:MotionRect;to:MotionRect;target?:HTMLElement|null};
export function flightPose(flight:CardFlight,progress:number){
  const p=unitProgress(progress,1);
  const eased=easeInOut(p);
  const {from,to,movement}=flight;
  const mix=(a:number,b:number)=>a+(b-a)*eased;
  const lift=movement.kind==="rotation"?0:Math.sin(Math.PI*eased)*Math.min(18,Math.hypot(to.left-from.left,to.top-from.top)*.055);
  const width=mix(from.width,to.width),height=mix(from.height,to.height);
  const x=mix(from.left+from.width/2,to.left+to.width/2)-width/2;
  const y=mix(from.top+from.height/2,to.top+to.height/2)-height/2-lift;
  const flip=movement.sourceFace?.art!==movement.destinationFace?.art;
  const face=flip&&p>=.5?movement.destinationFace:movement.sourceFace;
  const flipScale=flip?Math.max(.025,Math.abs(Math.cos(Math.PI*p))):1;
  const delta=((to.rotation-from.rotation+540)%360)-180;
  const rotation=from.rotation+delta*eased;
  return {x,y,width,height,rotation,flipScale,face,opacity:movement.to.zone==="batch"&&p>.8?1-(p-.8)/.2:1};
}
