"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import {LucideIcon} from "../design-system/LucideIcon";
import {readTestSession,type TestSessionRecovery} from "../../lib/testing/session";
import styles from "./TestingLauncher.module.css";

export function TestingLauncher({accountId}:{accountId:string}){
  const [recovery,setRecovery]=useState<TestSessionRecovery|null>(null);
  useEffect(()=>{
    try{setRecovery(readTestSession(window.sessionStorage,accountId));}
    catch{setRecovery({kind:"unavailable",message:"Session storage is unavailable."});}
  },[accountId]);
  return <section className={styles.launcher} aria-label="Gameplay testing">
    <div className={styles.row}>
      <LucideIcon name="gamepad-2" size={20}/>
      <div className={styles.identity}><strong>Standard match</strong>{recovery?.kind==="ready"&&<small>Local session</small>}</div>
      <Link href="/admin/testing" className="bb-button bb-button--primary"><LucideIcon name="play" size={16}/>{recovery?.kind==="ready"?"Resume":"Open test"}</Link>
    </div>
    {recovery?.kind==="invalid"&&<p role="status">Saved test requires review. Open it to restart.</p>}
    {recovery?.kind==="unavailable"&&<p role="status">{recovery.message}</p>}
  </section>;
}
