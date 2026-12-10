"use client";
import {useEffect,useState} from "react";
import {useSearchParams} from "next/navigation";
import Link from "next/link";
import {parseCardAuthoringBundle,serializeCardAuthoringBundle,type CardAuthoringBundle} from "../../lib/content/card-authoring";
import {ResponsiveCardImage} from "../cards/ResponsiveCardImage";
import {ActionButton,StatusChip} from "../design-system/primitives";
import styles from "./CardTestHandoff.module.css";

export function CardTestHandoff({accountId}:{accountId:string}){
  const params=useSearchParams(),cardId=params.get("card")??"",token=params.get("handoff")??"";
  const [bundle,setBundle]=useState<CardAuthoringBundle|null>(null),[error,setError]=useState("");
  useEffect(()=>{
    try{
      if(!/^[a-f0-9-]{36}$/i.test(token))throw Error("No valid card test handoff was supplied.");
      const raw=sessionStorage.getItem("bbp-card-test-handoff-v1:"+token);
      if(!raw)throw Error("The draft handoff is not available in this browser tab.");
      const handoff=JSON.parse(raw);
      if(handoff.accountId!==accountId||Date.now()-handoff.createdAt>86_400_000)throw Error("The draft handoff has expired or belongs to a different account.");
      const review=parseCardAuthoringBundle(handoff.bundle);
      if(review.card.id!==cardId||!review.authoredDefinition||review.issues.some(issue=>issue.severity==="error"))throw Error("The draft is not structurally valid for testing.");
      setBundle(review);setError("");
    }catch(cause){setError(cause instanceof Error?cause.message:"The card draft could not be loaded.");}
  },[accountId,cardId,token]);
  const back="/compendium?card="+encodeURIComponent(cardId)+"&printing="+encodeURIComponent(cardId);
  return <main className={styles.page}><Link href={back}>Return to Compendium</Link><h1>Gameplay Testing Environment</h1>
    {error?<p role="alert">{error}</p>:bundle?<div className={styles.content}><ResponsiveCardImage card={{...bundle.card,id:bundle.card.id,catalogId:bundle.card.id}} presentation="inspector"/><section><StatusChip tone="warning">Isolated draft handoff</StatusChip><h2>{bundle.card.displayName}</h2><p>{bundle.card.id} · {bundle.authoredDefinition?.abilities.length} authored abilities</p><p>The draft has been transferred successfully. The dedicated gameplay testing environment will consume this handoff when its isolated execution adapter is implemented. No active match or live catalogue has been modified.</p><ActionButton type="button" onClick={()=>{const url=URL.createObjectURL(new Blob([serializeCardAuthoringBundle(bundle)],{type:"application/json"}));const anchor=document.createElement("a");anchor.href=url;anchor.download=bundle.card.id+"-test-draft.json";anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}}>Export test draft</ActionButton></section></div>:<p role="status">Loading card draft…</p>}
  </main>;
}
