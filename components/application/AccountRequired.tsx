"use client";

import {ACCOUNT_FEATURES,rememberAccountIntent,type AccountFeature} from "../../lib/account-intent";
import {safeAccountReturn} from "../../lib/account-access";
import {LucideIcon} from "../design-system/LucideIcon";
import {useAppFields} from "./AppProvider";
import {StateLayout} from "./StateLayout";

type Props={
  feature:AccountFeature;
  variant?:"page"|"inline"|"drawer";
  returnTo?:()=>string;
  beforeAccess?:()=>void;
};
export function AccountRequired({feature,variant="page",returnTo,beforeAccess}:Props){
  const {requestAccountAccess}=useAppFields(["requestAccountAccess"]);
  const copy=ACCOUNT_FEATURES[feature];
  const open=(mode:"login"|"signup")=>{
    const current=window.location.pathname+window.location.search+window.location.hash;
    rememberAccountIntent(feature,{returnTo:safeAccountReturn(returnTo?.(),current)});
    beforeAccess?.();
    requestAccountAccess(mode, true);
  };
  return <StateLayout data-account-required={feature} variant={variant} aria-label={copy.title} visual={variant!=="inline"?<LucideIcon name={copy.icon} size={48}/>:null} title={variant==="inline"?undefined:copy.title} heading={variant==="drawer"?"h3":"h1"} description={copy.copy} actions={<>
    <button type="button" data-account-access="signup" className="bb-button bb-button--primary" onClick={()=>open("signup")}>Create Account</button>
    <button type="button" data-account-access="login" className="bb-button bb-button--quiet" onClick={()=>open("login")}>Log In</button>
  </>}/>;
}
