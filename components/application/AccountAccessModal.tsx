"use client";
import {LoadingIndicator} from "./LoadingIndicator";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { usePathname } from "next/navigation";
import { accountIntentCopy, clearAccountIntent, isAccountFeature, readAccountIntent, rememberAccountIntent } from "../../lib/account-intent";
import { brawlerNameError, newPasswordError, normalizeBrawlerName, safeAccountReturn, transferableGuestLabels, validAccountEmail } from "../../lib/account-access";
import { generateRecoveryCode, normalizeRecoveryCode, validRecoveryCode } from "../../lib/recovery-code";
import { LucideIcon } from "../design-system/LucideIcon";
import { useAppFields } from "./AppProvider";
import { RecoveryCodeContent } from "./RecoveryCodeDialog";
import { EmailRecoveryPanel } from "./EmailRecoveryPanel";
import { jsonObject, jsonErrorMessage } from "../../lib/json-response";
import styles from "./AccountAccessModal.module.css";

export type AccountAccessMode = "login" | "signup";
type AccessView = AccountAccessMode | "recovery" | "legacy-recovery" | "saved";

function PasswordField({label,value,onChange,creating=false,help,invalid=false,disabled=false}:{label:string;value:string;onChange:(value:string)=>void;creating?:boolean;help?:string;invalid?:boolean;disabled?:boolean}) {
  const [visible,setVisible] = useState(false);
  const id = useId(), helpId=useId();
  return <div className={styles.field}>
    <label htmlFor={id}>{label}</label>
    <div className={styles.passwordField}>
      <input id={id} className="bb-field" type={visible?"text":"password"} autoComplete={creating?"new-password":"current-password"}
        minLength={creating?10:undefined} maxLength={128} required disabled={disabled}
        aria-describedby={help?helpId:undefined} aria-invalid={invalid} value={value} onChange={event=>onChange(event.target.value)} />
      <button className={styles.reveal} type="button" aria-label={(visible?"Hide ":"Show ")+label.toLowerCase()} aria-pressed={visible}
        disabled={disabled} onClick={()=>setVisible(old=>!old)}><LucideIcon name={visible?"eye-off":"eye"} size={20}/></button>
    </div>
    {help&&<small id={helpId} className={invalid?styles.fieldError:undefined}>{help}</small>}
  </div>;
}

export function AccountAccessModal({mode,onClose}:{mode:AccountAccessMode;onClose:()=>void}) {
  const pathname=usePathname();
  const {profile,guestData,authBusy,authChecking,authenticate}=useAppFields(["profile","guestData","authBusy","authChecking","authenticate"]);
  const locked=pathname==="/play/match";
  const [intent]=useState(()=>readAccountIntent());
  const [view,setView]=useState<AccessView>(mode);
  const [displayName,setDisplayName]=useState(profile.name==="Guest Brawler"?"":profile.name);
  const [email,setEmail]=useState("");
  const [password,setPassword]=useState("");
  const [confirmation,setConfirmation]=useState("");
  const [bringLocalData,setBringLocalData]=useState(true);
  const [recoveryCode,setRecoveryCode]=useState("");
  const [replacementCode,setReplacementCode]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [retryUntil,setRetryUntil]=useState(0),[now,setNow]=useState(0);
  const pending=useRef(false);
  const dialogRef=useRef<HTMLDialogElement>(null),heading=useRef<HTMLHeadingElement>(null),content=useRef<HTMLDivElement>(null);
  const titleId=useId(),emailId=useId(),nameId=useId(),codeId=useId();

  const labels=transferableGuestLabels(guestData);
  const nameError=view==="signup"&&displayName?brawlerNameError(displayName):"";
  const mismatch=view!=="login"&&confirmation&&confirmation!==password;
  const waiting=Math.max(0,Math.ceil((retryUntil-now)/1000));
  const disabled=busy||authBusy||authChecking||locked;
  const valid=validAccountEmail(email)&&Boolean(password)&&
    (view==="login"||(!newPasswordError(password,confirmation)&&(view==="signup"?!brawlerNameError(displayName):validRecoveryCode(recoveryCode))));
  const title=view==="login"?"Log In":view==="signup"?"Create Account":view==="recovery"?"Reset Password":view==="legacy-recovery"?"Use Saved Recovery Code":"Save Recovery Code";

  useEffect(()=>{
    const dialog=dialogRef.current;
    if(!dialog)return;
    const origin=document.activeElement instanceof HTMLElement?document.activeElement:null;
    const previous=document.body.style.overflow;
    document.body.style.overflow="hidden";
    dialog.showModal();
    return()=>{
      if(dialog.open)dialog.close();
      document.body.style.overflow=previous;
      requestAnimationFrame(()=>{
        if(document.querySelector("dialog[open]:modal"))return;
        // A route refresh may replace the gate while the dialog is open.
        const target=origin?.isConnected && origin!==document.body ? origin :
          document.querySelector<HTMLElement>(`[data-account-required][data-variant="page"] [data-account-access="${mode}"]`);
        if(target?.isConnected&&target.getClientRects().length&&!target.closest("dialog:not([open])"))target.focus();
        else document.querySelector<HTMLElement>('[aria-label="Open profile menu"]')?.focus();
      });
    };
  },[mode]);
  useEffect(()=>{heading.current?.focus();if(content.current)content.current.scrollTop=0;},[view]);
  useEffect(()=>{
    if(!retryUntil)return;
    const tick=()=>{const t=Date.now();setNow(t);if(t>=retryUntil)setRetryUntil(0);};
    tick();const timer=window.setInterval(tick,1000);return()=>window.clearInterval(timer);
  },[retryUntil]);

  const switchView=(next:AccessView)=>{
    if(pending.current||authBusy||view==="saved")return;
    setPassword("");setConfirmation("");setRecoveryCode("");setError("");setView(next);
  };
  const requestClose=()=>{
    if(pending.current||authBusy||view==="saved")return;
    onClose();
  };
  const rateLimit=(seconds:number)=>{
    const current=Date.now();setNow(current);
    setRetryUntil(current+(Number.isFinite(seconds)?Math.max(1,seconds):60)*1000);
  };
  const submit=async(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();
    if(pending.current||disabled||waiting>0||!valid||view==="saved")return;
    pending.current=true;setBusy(true);setError("");
    try {
      if(view==="legacy-recovery"){
        const nextRecoveryCode=generateRecoveryCode();
        const response=await fetch("/api/auth",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({
          action:"recover-password",email:email.trim(),recoveryCode:normalizeRecoveryCode(recoveryCode),newPassword:password,nextRecoveryCode,
        })});
        const result=jsonObject(await response.json().catch(()=>null));
        if(response.status===429)rateLimit(Number(response.headers.get("retry-after")??result.retryAfter??60));
        if(!response.ok||result.ok !== true)throw new Error(jsonErrorMessage(result.error,"Password could not be reset. Please try again."));
        setReplacementCode(nextRecoveryCode);setPassword("");setConfirmation("");setRecoveryCode("");setView("saved");
      }else{
        // Keep the initiating intent, including its destination, bound to this attempt.
        const returnTo=safeAccountReturn(intent?.returnTo,pathname+window.location.search+window.location.hash);
        if(intent)rememberAccountIntent(intent.reason,{deckId:intent.deckId,returnTo});
        else clearAccountIntent();
        const result=await authenticate(view,{
          email:email.trim(),password,
          ...(view==="signup"?{displayName:normalizeBrawlerName(displayName),faction:profile.faction,importLocalData:bringLocalData&&labels.length>0}:{}),
          returnTo,
        });
        if(!result?.ok&&!result?.sessionEstablished){
          if(result?.retryAfter)rateLimit(result.retryAfter);
          setError(result?.error??"Account request failed. Please try again.");
        }
      }
    }catch(cause){setError(cause instanceof Error?cause.message:"Account request failed. Please try again.");}
    finally{pending.current=false;setBusy(false);}
  };
  const acknowledge=()=>{
    setReplacementCode("");setError("");setView("login");
  };
  const context=intent&&intent.reason!=="generic"&&!isAccountFeature(intent.reason)&&view!=="recovery"&&view!=="legacy-recovery"&&view!=="saved"?
    (view==="signup"?accountIntentCopy(intent.reason).copy:"Log in to continue to your requested account feature."):null;

  return <dialog ref={dialogRef} className={styles.dialog} data-account-access aria-labelledby={titleId}
    onCancel={event=>{event.preventDefault();requestClose();}}
    onClick={event=>{
      if(event.target!==event.currentTarget||window.matchMedia("(max-width: 850px)").matches)return;
      const r=event.currentTarget.getBoundingClientRect();
      if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)requestClose();
    }}>
    <header className={styles.header}>
      {(view==="recovery"||view==="legacy-recovery")&&<button type="button" className={styles.iconButton} aria-label="Back to Log In" disabled={busy||authBusy} onClick={()=>switchView("login")}><LucideIcon name="arrow-left" size={24}/></button>}
      <h2 id={titleId} ref={heading} tabIndex={-1}>{title}</h2>
      {view!=="saved"&&<button type="button" className={styles.iconButton} aria-label="Close account window" disabled={busy||authBusy} onClick={requestClose}><LucideIcon name="x" size={24}/></button>}
    </header>
    <div ref={content} className={styles.content}>
      {view==="saved"?<RecoveryCodeContent reset code={replacementCode} onAcknowledge={acknowledge}/>:view==="recovery"?<EmailRecoveryPanel email={email} onEmailChange={setEmail} onSuccess={()=>switchView("login")} onLegacy={()=>switchView("legacy-recovery")}/>:<form className={styles.form} onSubmit={event=>void submit(event)} aria-busy={busy||authBusy}>
        {context&&<p className={styles.help}>{context}</p>}
        {view==="legacy-recovery"&&<p className={styles.help}>Enter the recovery code you saved before email verification became available.</p>}
        <fieldset className={styles.fields} disabled={disabled}>
          {view==="signup"&&<div className={styles.field}>
            <label htmlFor={nameId}>Brawler name</label>
            <input id={nameId} className="bb-field" autoComplete="nickname" value={displayName} maxLength={20} required onChange={event=>setDisplayName(event.target.value)} aria-invalid={Boolean(nameError)} aria-describedby={nameId+"-help"}/>
            <small id={nameId+"-help"} className={nameError?styles.fieldError:undefined}>{nameError||"Maximum 20 characters."}</small>
          </div>}
          <div className={styles.field}>
            <label htmlFor={emailId}>Email address</label>
            <input id={emailId} className="bb-field" type="email" autoComplete="username" value={email} maxLength={254} required onChange={event=>setEmail(event.target.value)} aria-invalid={Boolean(email&&!validAccountEmail(email))} aria-describedby={email&&!validAccountEmail(email)?emailId+"-help":undefined}/>
            {email&&!validAccountEmail(email)&&<small className={styles.fieldError} id={emailId+"-help"}>Enter a valid email address.</small>}
          </div>
          {view==="legacy-recovery"&&<div className={styles.field}>
            <label htmlFor={codeId}>Recovery code</label>
            <input id={codeId} className="bb-field" autoComplete="off" autoCapitalize="characters" spellCheck={false} value={recoveryCode} maxLength={64} required
              placeholder="XXXX-XXXX-XXXX-XXXX-XXXX" onChange={event=>setRecoveryCode(event.target.value)} onBlur={()=>setRecoveryCode(normalizeRecoveryCode(recoveryCode))}/>
          </div>}
          <PasswordField key={view+":password"} label={view==="legacy-recovery"?"New password":"Password"} value={password} onChange={setPassword} creating={view!=="login"} disabled={disabled} help={view==="login"?undefined:"10–128 characters."}/>
          {view!=="login"&&<PasswordField key={view+":confirmation"} label={view==="legacy-recovery"?"Confirm new password":"Confirm password"} value={confirmation} onChange={setConfirmation} creating disabled={disabled} invalid={Boolean(mismatch)} help={mismatch?"Passwords do not match.":undefined}/>}
          {view==="login"&&<button type="button" className={styles.textButton+" "+styles.forgot} onClick={()=>switchView("recovery")}>Forgot password?</button>}
          {view==="signup"&&labels.length>0&&<label className={styles.importChoice}>
            <input type="checkbox" checked={bringLocalData} onChange={event=>setBringLocalData(event.target.checked)}/>
            <span><strong>Bring my local progress</strong><small>{labels.join(" · ")}</small><small>Your guest copy remains unchanged on this device.</small></span>
          </label>}
        </fieldset>
        {view==="legacy-recovery"&&<p className={styles.help}>Your saved recovery code can only be used while your email remains unverified. Password reset signs out existing sessions.</p>}
        {locked&&<p className={styles.notice} role="status">Return to the lobby before changing account identity.</p>}
        {error&&<p className={styles.error} role="alert">{error}</p>}
        {waiting>0&&<p className={styles.help}>Try again in {waiting} seconds.</p>}
        <button type="submit" className="bb-button bb-button--primary" disabled={disabled||!valid||waiting>0}>{(busy||authBusy)&&<LoadingIndicator size="sm" tone="inherit"/>}{busy||authBusy?"Connecting…":title}</button>
        {view!=="legacy-recovery"&&<p className={styles.switchMode}>{view==="login"?"Don't have an account?":"Already have an account?"} <button type="button" className={styles.textButton} disabled={busy||authBusy} onClick={()=>switchView(view==="login"?"signup":"login")}>{view==="login"?"Create Account":"Log In"}</button></p>}
      </form>}
    </div>
  </dialog>;
}

const PROMPTS={
  "publish-deck":{title:"Account required to publish",copy:"Your deck is saved privately on this device. Create an account to publish it under your Brawler name."},
  "favorite-deck":{title:"Account required to favorite",copy:"Create an account or log in to save this Public deck to My Favorites."},
  "deck-saved":{title:"Deck saved on this device",copy:"Create an account to back up your decks and access them on other devices."},
  "match-complete":{title:"Match complete",copy:"Create an account to protect eligible progress and unlock achievements."},
} as const;
export function GuestAccountPrompt({reason,onLogin,onRegister,onDismiss}:{reason:keyof typeof PROMPTS;onLogin:()=>void;onRegister:()=>void;onDismiss:()=>void}) {
  const prompt=PROMPTS[reason];
  const select=(mode:AccountAccessMode)=>{
    const previous=readAccountIntent();
    rememberAccountIntent(reason,{returnTo:window.location.pathname+window.location.search,deckId:previous?.reason===reason?previous.deckId:undefined});
    if(mode==="signup")onRegister();else onLogin();
  };
  return <aside className={styles.prompt} data-ui="guest-account-prompt" aria-label={prompt.title}>
    <div className={styles.promptHeader}><strong>{prompt.title}</strong><button type="button" className={styles.iconButton} aria-label="Dismiss account prompt" onClick={onDismiss}><LucideIcon name="x" size={20}/></button></div>
    <p role="status">{prompt.copy}</p>
    <div className={styles.promptActions}><button type="button" className="bb-button bb-button--primary" onClick={()=>select("signup")}>Create Account</button><button type="button" className="bb-button" onClick={()=>select("login")}>Log In</button></div>
  </aside>;
}
