import type {MotionRect} from "../geometry/boardAnchors";
import type {CardMovement} from "../events/cardMovement";
import {easeInOut,unitProgress} from "./elementMotion";
export type CardFlight={movement:CardMovement;from:MotionRect;to:MotionRect;target?:HTMLElement|null;initialFlipScale?:number};
export function flightPose(flight:CardFlight,progress:number){
  const p=unitProgress(progress,1);
  const damage=flight.movement.kind==="damage-reveal";
  const liftProgress=damage?Math.min(1,p/.16):0;
  const travel=damage?Math.max(0,(p-.16)/.84):p;
  const eased=easeInOut(travel);
  const {from,to,movement}=flight;
  const mix=(a:number,b:number)=>a+(b-a)*eased;
  const lift=movement.kind==="rotation"?0:damage?Math.min(22,Math.max(6,from.height*.16))*liftProgress*(1-travel):Math.sin(Math.PI*eased)*Math.min(18,Math.hypot(to.left-from.left,to.top-from.top)*.055);
  const enlargement=damage?1+.12*Math.sin(Math.PI*p):1;
  const width=mix(from.width,to.width)*enlargement,height=mix(from.height,to.height)*enlargement;
  const x=mix(from.left+from.width/2,to.left+to.width/2)-width/2;
  const y=mix(from.top+from.height/2,to.top+to.height/2)-height/2-lift;
  const flip=movement.sourceFace?.art!==movement.destinationFace?.art;
  const face=flip&&p>=.5?movement.destinationFace:movement.sourceFace;
  const natural=flip?Math.max(.025,Math.abs(Math.cos(Math.PI*p))):1;
  const flipScale=natural*(1-((1-(flight.initialFlipScale??1))*Math.max(0,1-p*4)));
  const delta=((to.rotation-from.rotation+540)%360)-180;
  const rotation=from.rotation+delta*eased;
  return {x,y,width,height,rotation,flipScale,face,opacity:movement.to.zone==="batch"&&p>.8?1-(p-.8)/.2:1};
}
