import {OriginalImage} from "../media/OriginalImage";
import type {ReactNode} from "react";
import {StateLayout,type StateVariant} from "./StateLayout";
import {LoadingIndicator} from "./LoadingIndicator";

export function LoadingScreen({variant="page",label="Loading…",branded=false,actions}:{variant?:StateVariant;label?:string;branded?:boolean;actions?:ReactNode}){
  return <StateLayout data-ui="loading-screen" variant={variant} visual={<>
    {branded&&<OriginalImage src="/assets/branding/logo.png" alt="Bakugan Battle Planet Online" width={144} height={124} style={{objectFit:"contain",marginBottom:20}}/>}
    <LoadingIndicator size={variant==="section"?"md":"lg"}/>
  </>} description={label} role="status" aria-busy="true" actions={actions}/>;
}
