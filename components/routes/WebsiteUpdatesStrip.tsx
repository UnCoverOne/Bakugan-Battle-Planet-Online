"use client";

import { LucideIcon } from "../design-system/LucideIcon";
import { jsonObject } from "../../lib/json-response";
import { useEffect, useState } from "react";
import Link from "next/link";
import {patchHref,articleTypeLabel,type ArticleType} from "../../lib/patch-notes-presentation";
import { APPLICATION_VERSION } from "../../lib/content/versions";
import styles from "./WebsiteUpdatesStrip.module.css";

export function WebsiteUpdatesStrip() {
  const [latest,setLatest]=useState<{version:string;title:string;status:string;articleKey:string;articleType:ArticleType}|null>(null);
  useEffect(()=>{let active=true;fetch("/api/updates",{cache:"no-store"}).then(r=>r.ok?r.json():null).then(x=>{const patch=jsonObject(jsonObject(x).latest);if(active&&typeof patch.version==="string"&&typeof patch.title==="string"&&typeof patch.status==="string")setLatest({version:patch.version,title:patch.title,status:patch.status,articleKey:typeof patch.articleKey==="string"?patch.articleKey:patch.version,articleType:patch.articleType==="release"?"release":"patch"});}).catch(()=>{});return ()=>{active=false;};},[]);
  return (
    <section className={styles.strip} aria-labelledby="home-updates-title">
      <div className={styles.identity}>
        <span className={styles.icon} aria-hidden="true">
          <LucideIcon name="refresh-cw"/>
        </span>
        <div className={styles.summary}>
          <h2 id="home-updates-title">Website Updates</h2>
          <p>{latest?<>{latest.title} <span aria-hidden="true">·</span> {latest.status}</>:"Explore release notes and patch notes."}</p>
        </div>
      </div>
      <div className={styles.actions}>
        <span className={styles.version} aria-label={`Website version ${APPLICATION_VERSION}`}>v{APPLICATION_VERSION}</span>
        <Link href={latest?patchHref(latest.articleKey):"/updates"}>{latest?articleTypeLabel(latest.articleType):"All Updates"} <LucideIcon name="arrow-up-right" size={16}/></Link>
      </div>
    </section>
  );
}
