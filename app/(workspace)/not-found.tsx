"use client";
import Link from "next/link";
import {SystemState} from "../../components/application/SystemState";
export default function WorkspaceNotFound(){return <SystemState tone="notFound" title="Page not found" description="This page may have moved or been removed." actions={<><Link className="bb-button bb-button--primary" href="/">Return to Home</Link><button type="button" className="bb-button bb-button--quiet" onClick={()=>history.back()}>Go Back</button></>}/>;}
