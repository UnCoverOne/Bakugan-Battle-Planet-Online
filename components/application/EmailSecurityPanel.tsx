"use client";

import {useState,type FormEvent} from "react";
import {validAccountEmail} from "../../lib/account-access";
import styles from "./SettingsMenu.module.css";

type Reply={ok?:boolean;sent?:boolean;verified?:boolean;error?:string};
async function action(name:string,fields:Record<string,string>):Promise<Reply>{
  const response=await fetch("/api/auth",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:name,...fields})});
  const result=await response.json().catch(()=>({})) as Reply;
  if(!response.ok||result.ok!==true)throw new Error(result.error||"The email request failed.");
  return result;
}

export function EmailSecurityPanel({mode,currentEmail}:{mode:"verification"|"email";currentEmail:string}) {
  const [newEmail,setNewEmail]=useState(""),[password,setPassword]=useState(""),[code,setCode]=useState("");
  const [sent,setSent]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const change=mode==="email";
  const submit=async(event:FormEvent)=>{
    event.preventDefault();if(busy)return;setBusy(true);setError("");setNotice("");
    try {
      if(!sent) {
        const result=await action(change?"request-email-change":"request-email-verification",change?{newEmail:newEmail.trim(),currentPassword:password}:{});
        if(result.verified){setNotice("Your email address is already verified.");return;}
        setSent(true);
        setNotice(result.sent===false?"A code was requested recently. Use the latest code in your inbox.":"A six-digit code has been sent. It expires in 10 minutes.");
      } else {
        await action(change?"confirm-email-change":"verify-email",{code});
        setNotice(change?"Email address changed and verified.":"Email address verified.");
        // Refresh the authenticated account identity and verification status.
        window.location.reload();
      }
    }catch(error){setError(error instanceof Error?error.message:"The email request failed.");}
    finally{setBusy(false);}
  };
  return <form className={styles.form} onSubmit={event=>void submit(event)} aria-busy={busy}>
    {change?<p>To change your account email, confirm your current password. We will email a one-time code to your new address.</p>:
      <p>Verify {currentEmail} to protect your account and enable email-based recovery. Existing saved recovery codes are retired after verification.</p>}
    {change&&!sent&&<>
      <label>New email address<input className="bb-field" type="email" autoComplete="email" maxLength={254} required value={newEmail} onChange={event=>setNewEmail(event.target.value)}/></label>
      <label>Current password<input className="bb-field" type="password" autoComplete="current-password" required value={password} onChange={event=>setPassword(event.target.value)}/></label>
    </>}
    {sent&&<label>Six-digit email code<input className="bb-field" type="text" inputMode="numeric" pattern="[0-9]{6}" autoComplete="one-time-code" maxLength={6} required value={code} onChange={event=>setCode(event.target.value.replace(/[^0-9]/g,""))}/></label>}
    {error&&<p className={styles.error} role="alert">{error}</p>}
    {notice&&<p className={styles.notice} role="status">{notice}</p>}
    <button className="bb-button bb-button--primary" type="submit" disabled={busy||(change&&!sent&&(!validAccountEmail(newEmail)||!password))||(sent&&!/^[0-9]{6}$/.test(code))}>
      {busy?"Working…":sent?"Confirm Code":"Send Verification Code"}
    </button>
  </form>;
}
