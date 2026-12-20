"use client";

import { LucideIcon } from "../design-system/LucideIcon";
import { jsonObject } from "../../lib/json-response";
import { useEffect, useState } from "react";
import Link from "next/link";
import { patchHref, articleTypeLabel, type ArticleType } from "../../lib/patch-notes-presentation";
import { APPLICATION_VERSION } from "../../lib/content/versions";
import styles from "./WebsiteUpdatesStrip.module.css";

export function WebsiteUpdatesStrip() {
  const [showcase, setShowcase] = useState<{
    title: string; status: string; articleKey: string; articleType: ArticleType;
  } | null>(null);
  useEffect(() => {
    let active = true;
    fetch("/api/updates", { cache: "no-store" })
      .then((response) => response.ok ? response.json() : null)
      .then((result) => {
        const updates = jsonObject(result);
        const article = jsonObject(updates.showcase ?? updates.latest);
        if (!active || typeof article.title !== "string" || typeof article.status !== "string" ||
            typeof article.articleKey !== "string") return;
        setShowcase({
          title: article.title,
          status: article.status,
          articleKey: article.articleKey,
          articleType: article.articleType === "release" ? "release" : "patch",
        });
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);
  return (
    <section className={styles.strip} aria-labelledby="home-updates-title">
      <div className={styles.identity}>
        <span className={styles.icon} aria-hidden="true">
          <LucideIcon name="refresh-cw"/>
        </span>
        <div className={styles.summary}>
          <h2 id="home-updates-title">Website Updates</h2>
          <p>{showcase ? <>{showcase.title} <span aria-hidden="true">·</span> {showcase.status}</> : "Explore release notes and patch notes."}</p>
        </div>
      </div>
      <div className={styles.actions}>
        <span className={styles.version} aria-label={`Website version ${APPLICATION_VERSION}`}>v{APPLICATION_VERSION}</span>
        <Link href={showcase ? patchHref(showcase.articleKey) : "/updates"}>
          {showcase ? articleTypeLabel(showcase.articleType) : "All Updates"} <LucideIcon name="arrow-up-right" size={16}/>
        </Link>
      </div>
    </section>
  );
}
