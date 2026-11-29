"use client";

import {useId} from "react";
import {ACCOUNT_FEATURES,rememberAccountIntent,type AccountFeature} from "../../lib/account-intent";
import {safeAccountReturn} from "../../lib/account-access";
import {LucideIcon} from "../design-system/LucideIcon";
import {useAppFields} from "./AppProvider";
import styles from "./AccountRequired.module.css";

type Props={
  feature:AccountFeature;
  variant?:"page"|"inline"|"drawer";
  returnTo?:()=>string;
  beforeAccess?:()=>void;
};
export function AccountRequired({feature,variant="page",returnTo,beforeAccess}:Props){
  const {requestAccountAccess}=useAppFields(["requestAccountAccess"]);
  const copy=ACCOUNT_FEATURES[feature],headingId=useId();
  const open=(mode:"login"|"signup")=>{
    const current=window.location.pathname+window.location.search+window.location.hash;
    rememberAccountIntent(feature,{returnTo:safeAccountReturn(returnTo?.(),current)});
    beforeAccess?.();
    requestAccountAccess(mode, true);
  };
  return <section className={styles.gate} data-account-required={feature} data-variant={variant} aria-labelledby={variant==="inline"?undefined:headingId} aria-label={variant==="inline"?"Ranked account access":undefined}>
    {variant!=="inline"&&<LucideIcon className={styles.icon} name={copy.icon} size={48}/>}
    {variant==="page"?<h1 id={headingId}>{copy.title}</h1>:variant==="drawer"?<h3 id={headingId}>{copy.title}</h3>:null}
    <p>{copy.copy}</p>
    <div className={styles.actions}>
      <button type="button" className="bb-button bb-button--primary" onClick={()=>open("signup")}>Create Account</button>
      <button type="button" className="bb-button" onClick={()=>open("login")}>Log In</button>
    </div>
  </section>;
}
