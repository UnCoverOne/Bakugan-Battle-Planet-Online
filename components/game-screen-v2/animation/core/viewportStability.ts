/** One environment observer per active battlefield. Geometry-sensitive jobs
 * settle only on material changes, not visualViewport scrolling or minor browser chrome changes. */
export type ViewportSample={width:number;height:number;scale:number};
export function meaningfulViewportChange(previous:ViewportSample,next:ViewportSample){
  return Math.abs(next.width-previous.width)>=1||Math.abs(next.scale-previous.scale)>=.01||Math.abs(next.height-previous.height)>=140;
}
function sampleViewport():ViewportSample{
  const viewport=window.visualViewport;
  return {width:viewport?.width??window.innerWidth,height:viewport?.height??window.innerHeight,scale:viewport?.scale??1};
}
export function observePresentationEnvironment(cancel:(reason:string)=>void){
  const root=document.documentElement;
  let previous=sampleViewport(),settleTimer:number|undefined;
  const stable=()=>{
    settleTimer=undefined;delete root.dataset.viewportChanging;
    window.dispatchEvent(new Event("bbp-viewport-stable"));
  };
  const changed=(force=false)=>{
    const next=sampleViewport(),material=force||meaningfulViewportChange(previous,next);
    if(!material&&settleTimer===undefined)return;
    if(material){
      previous=next;root.dataset.viewportChanging="true";cancel("Viewport changed");
    }
    window.clearTimeout(settleTimer);
    settleTimer=window.setTimeout(stable,180);
  };
  const resize=()=>changed(),orientation=()=>changed(true);
  const visibility=()=>{if(document.hidden)cancel("Page hidden");};
  window.addEventListener("resize",resize,{passive:true});
  window.addEventListener("orientationchange",orientation,{passive:true});
  window.visualViewport?.addEventListener("resize",resize,{passive:true});
  document.addEventListener("visibilitychange",visibility);
  return()=>{
    window.removeEventListener("resize",resize);window.removeEventListener("orientationchange",orientation);
    window.visualViewport?.removeEventListener("resize",resize);document.removeEventListener("visibilitychange",visibility);
    window.clearTimeout(settleTimer);delete root.dataset.viewportChanging;cancel("Battlefield unmounted");
  };
}
