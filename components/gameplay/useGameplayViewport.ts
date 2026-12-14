"use client";
import {useLayoutEffect,useRef} from "react";

// The persistent HUD spans the usable workspace. Publish its client coordinates
// for fixed descendants and body portals. Pointer and animation coordinates
// stay in client space, so neither needs a second translation.
export function useGameplayViewport(){
  const ref=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const hud=ref.current;
    if(!hud)return;
    const root=document.documentElement;
    const keys=["left","top","right","bottom","width","height","x","y"];
    let previous:number[]=[];
    const update=()=>{
      const {left,top,right,bottom,width,height}=hud.getBoundingClientRect();
      const bounds=[left,top,innerWidth-right,innerHeight-bottom,width,height,left+width/2,top+height/2];
      // Resolve responsive density from the usable surface, not the outer
      // desktop window. A phone utility sheet must not switch portrait mode.
      const portrait=width<=760&&(width<=480||height>width||matchMedia("(max-width:760px) and (orientation:portrait)").matches);
      const compact=width<=760||height<=500;
      hud.dataset.hudLayout=portrait?"portrait":"wide";
      hud.dataset.hudDensity=compact?"compact":"wide";
      const trackerWidth=portrait?width-8:Math.min(440,Math.max(240,width*.44));
      hud.toggleAttribute("data-hud-narrow-tracker",trackerWidth<348);
      if(bounds.every((value,i)=>value===previous[i]))return;
      const moved=left!==previous[0]||top!==previous[1]||right!==innerWidth-previous[2]||bottom!==innerHeight-previous[3];
      previous=bounds;
      keys.forEach((key,i)=>root.style.setProperty("--game-"+key,bounds[i]+"px"));
      root.toggleAttribute("data-game-constrained",width<innerWidth-1||bottom<innerHeight-1);
      if(moved)window.dispatchEvent(new Event("gameplay-viewport-moved"));
    };
    const observer=new ResizeObserver(update);
    observer.observe(hud);
    // Moving a fixed-width simulated viewport can change its origin alone.
    const workspace=hud.closest("[data-testing-workspace]");
    const changes=new MutationObserver(update);
    if(workspace)changes.observe(workspace,{attributes:true});
    changes.observe(hud,{childList:true});
    window.addEventListener("resize",update);
    update();
    return ()=>{
      changes.disconnect();observer.disconnect();
      window.removeEventListener("resize",update);
      keys.forEach(key=>root.style.removeProperty("--game-"+key));
      root.removeAttribute("data-game-constrained");
    };
  },[]);
  return ref;
}
