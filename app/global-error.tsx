"use client";
import "./blank-slate.css";
import "./design-system.css";
import {SystemState} from "../components/application/SystemState";
export default function GlobalError({reset,error}:{error:Error&{digest?:string};reset:()=>void}){
  return <html lang="en"><body><main><SystemState variant="viewport" tone="error" title="Unable to start" description="The application could not load. Your saved browser data has not been cleared." actions={<button className="bb-button bb-button--primary" type="button" onClick={reset}>Restart</button>}>{error.digest&&<small>Support reference: {error.digest}</small>}</SystemState></main></body></html>;
}
