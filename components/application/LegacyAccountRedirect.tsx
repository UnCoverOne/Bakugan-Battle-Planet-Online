"use client";
import {useEffect} from "react";
import {useRouter} from "next/navigation";
import {ACCOUNT_FEATURES,isAccountFeature,readAccountIntent} from "../../lib/account-intent";
import {safeAccountReturn} from "../../lib/account-access";

/** Compatibility only: the destination owns the shared account boundary. */
export function LegacyAccountRedirect({feature}:{feature?:string}){
  const router=useRouter();
  useEffect(()=>{
    const key=isAccountFeature(feature)?feature:"profile";
    const fallback=ACCOUNT_FEATURES[key].href;
    const intent=readAccountIntent();
    const candidate=safeAccountReturn(intent?.reason===key?intent.returnTo:undefined,fallback);
    const path=candidate.split(/[?#]/,1)[0];
    const expected=fallback.split("?",1)[0];
    // Do not let unrelated contextual actions hijack a legacy feature link.
    const destination=path===expected||path.startsWith(expected+"/")?candidate:fallback;
    router.replace(destination);
  },[feature,router]);
  return <p role="status">Opening account access…</p>;
}
