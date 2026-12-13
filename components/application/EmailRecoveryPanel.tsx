"use client";

import {useEffect,useState,type FormEvent} from "react";
import {validAccountEmail,newPasswordError} from "../../lib/account-access";
import styles from "./AccountAccessModal.module.css";

type Reply={ok?:boolean;error?:string;message?:string;retryAfter?:number};
async function send(action:string,body:Record<string,string>):Promise<Reply> {
  const response=await fetch("/api/auth",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action,...body})});
  const result=await response.json().catch(()=>({})) as Reply;
  if(!response.ok||result.ok!==true)throw Object.assign(new Error(result.error||"The email request could not be completed."),{retryAfter:result.retryAfter||Number(response.headers.get("retry-after"))});
  return result;
}

export function EmailRecoveryPanel({email,onEmailChange,onSuccess,onLegacy}:{email:string;onEmailChange:(value:string)=>void;onSuccess:()=>void;onLegacy:()=>void}) {
  const [sent,setSent]=useState(false),[code,setCode]=useState(""),[password,setPassword]=useState(""),[confirm,setConfirm]=useState("");
  const [busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const [resendAt,setResendAt]=useState(0),[retryAt,setRetryAt]=useState(0),[now,setNow]=useState(Date.now());
  useEffect(()=>{if(!resendAt&&!retryAt)return;const tick=()=>setNow(Date.now());const timer=window.setInterval(tick,1000);return()=>window.clearInterval(timer);},[resendAt,retryAt]);
  const retry=retryAt>now, canResend=resendAt<=now;
  const request=async()=>{
    setBusy(true);setError("");
    try {
      await send("request-password-reset",{email:email.trim()});
      setSent(true);setResendAt(Date.now()+60_000);
      setNotice("If this address belongs to an account, a six-digit code has been emailed. Check your spam folder too.");
    } catch (error) {
      setError(error instanceof Error?error.message:"Could not send code.");
      const seconds=Number((error as {retryAfter?:number})?.retryAfter);
      if(Number.isFinite(seconds)&&seconds>0)setRetryAt(Date.now()+seconds*1000);
    } finally {setBusy(false);}
  };
  const submit=async(event:FormEvent)=> {
    event.preventDefault();
    if(busy||retry)return;
    if(!sent){await request();return;}
    setBusy(true);setError("");
    try {
      await send("reset-password-with-email-code",{email:email.trim(),code,newPassword:password});
      onSuccess();
    } catch(error){
      setError(error instanceof Error?error.message:"Could not reset password.");
      const seconds=Number((error as {retryAfter?:number})?.retryAfter);
      if(Number.isFinite(seconds)&&seconds>0)setRetryAt(Date.now()+seconds*1000);
    } finally {setBusy(false);}
  };
  return <form className={styles.form} onSubmit={event=>void submit(event)} aria-busy={busy}>
    <p className={styles.help}>{sent?"Enter the code we emailed you, then choose a new password. Codes expire after 10 minutes and can only be used once.":"Enter your account email address to receive a temporary password reset code."}</p>
    <div className={styles.field}>
      <label htmlFor="bb-email-recovery-address">Email address</label>
      <input id="bb-email-recovery-address" className="bb-field" type="email" autoComplete="email" value={email} readOnly={sent} onChange={event=>onEmailChange(event.target.value)} required maxLength={254}/>
    </div>
    {sent&&<>
      <div className={styles.field}>
        <label htmlFor="bb-email-recovery-code">Six-digit email code</label>
        <input id="bb-email-recovery-code" className="bb-field" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={event=>setCode(event.target.value.replace(/[^0-9]/g,""))} placeholder="000000" required/>
      </div>
      <div className={styles.field}><label htmlFor="bb-email-recovery-password">New password</label>
        <input id="bb-email-recovery-password" className="bb-field" type="password" autoComplete="new-password" minLength={10} maxLength={128} value={password} onChange={event=>setPassword(event.target.value)} required/></div>
      <div className={styles.field}><label htmlFor="bb-email-recovery-confirm">Confirm new password</label>
        <input id="bb-email-recovery-confirm" className="bb-field" type="password" autoComplete="new-password" minLength={10} maxLength={128} value={confirm} onChange={event=>setConfirm(event.target.value)} required/></div>
    </>}
    {error&&<p className={styles.error} role="alert">{error}</p>}
    {notice&&<p className={styles.notice} role="status">{notice}</p>}
    {retry&&<p className={styles.help}>Try again in {Math.ceil((retryAt-now)/1000)} seconds.</p>}
    <button className="bb-button bb-button--primary" type="submit" disabled={busy||retry||!validAccountEmail(email)||(sent&&(!/^[0-9]{6}$/.test(code)||Boolean(newPasswordError(password,confirm))))}>{busy?"Working…":sent?"Reset Password":"Send Recovery Code"}</button>
    {sent&&<p className={styles.switchMode}><button className={styles.textButton} type="button" disabled={busy||retry||!canResend} onClick={()=>void request()}>{canResend?"Send another code":`Resend in ${Math.ceil((resendAt-now)/1000)}s`}</button></p>}
    <p className={styles.switchMode}><button className={styles.textButton} type="button" disabled={busy} onClick={onLegacy}>Use a previously saved recovery code instead</button></p>
  </form>;
}
