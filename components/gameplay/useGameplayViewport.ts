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
      if(bounds.every((value,i)=>value===previous[i]))return;
      const moved=left!==previous[0]||top!==previous[1];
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

// Live utility windows resize independently. Use layout dimensions so entrance
// translations never cause the battlefield to slide during a panel animation.
export function useUtilityInset(side:"left"|"right"){
  const ref=useRef<HTMLElement>(null);
  useLayoutEffect(()=>{
    const panel=ref.current;
    if(!panel)return;
    const style=document.documentElement.style;
    const key="--utility-"+side;
    const measure=()=>style.setProperty(key,(panel.offsetWidth+12)+"px");
    const observer=new ResizeObserver(measure);
    observer.observe(panel);
    measure();
    return ()=>{observer.disconnect();style.removeProperty(key);};
  },[side]);
  return ref;
}
