"use client";
import Link from "next/link";
import {SystemState} from "../../components/application/SystemState";
export default function WorkspaceError({error,reset}:{error:Error&{digest?:string};reset:()=>void}){
  return <SystemState tone="error" title="Page unavailable" description="This page could not be loaded." actions={<><button className="bb-button bb-button--primary" type="button" onClick={reset}>Try Again</button><Link className="bb-button bb-button--quiet" href="/">Return to Home</Link></>}>{error.digest&&<small>Support reference: {error.digest}</small>}</SystemState>;
}
