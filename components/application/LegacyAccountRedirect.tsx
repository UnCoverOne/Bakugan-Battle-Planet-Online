"use client";
import {LoadingScreen} from "./LoadingScreen";
import {useEffect} from "react";
import {useRouter} from "next/navigation";
import {legacyAccountDestination,readAccountIntent} from "../../lib/account-intent";

/** Compatibility only: the destination owns the shared account boundary. */
export function LegacyAccountRedirect({feature}:{feature?:string}){
  const router=useRouter();
  useEffect(()=>{router.replace(legacyAccountDestination(feature,readAccountIntent()));},[feature,router]);
  return <LoadingScreen label="Opening account access…"/>;
}
