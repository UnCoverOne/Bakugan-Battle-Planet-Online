"use client";
import {useEffect} from "react";
import Link from "next/link";
import {SystemState} from "../components/application/SystemState";
const STALE_ASSET_ERROR=/(?:error loading dynamically imported module|failed to fetch dynamically imported module|importing a module script failed|chunkloaderror|loading chunk .* failed)/i;
export default function ErrorScreen({error,reset}:{error:Error&{digest?:string};reset:()=>void}){
  const staleAsset=STALE_ASSET_ERROR.test(error.message??"");
  useEffect(()=>{console.error(JSON.stringify({event:"route_error",digest:error.digest,message:error.message,staleAsset}));},[error,staleAsset]);
  return <SystemState tone={staleAsset?"version":"error"} title={staleAsset?"Update required":"Page unavailable"} description={staleAsset?"A newer version of the website is available. Refresh to continue.":"This page could not be loaded. Your saved browser data has not been cleared."} actions={<><button className="bb-button bb-button--primary" type="button" onClick={staleAsset?()=>window.location.reload():reset}>{staleAsset?"Refresh":"Try Again"}</button><Link className="bb-button bb-button--quiet" href="/">Return to Home</Link></>}>{error.digest&&<small>Support reference: {error.digest}</small>}</SystemState>;
}
