"use client";
import { useRef } from "react";
import Link from "next/link";
import Image from "next/image";
import { patchDate } from "../../lib/patch-notes-presentation";
import styles from "../../app/(workspace)/updates/page.module.css";
type Preview = {key:string;href:string;title:string;version:string;type:string;date:string|null;cover?:string;bannerPosition?:number;bannerPositionX?:number};
export function RelatedArticles({articles}:{articles:Preview[]}) {
  const track=useRef<HTMLDivElement>(null);
  function move(direction:number) {
    const el=track.current;
    if(el) el.scrollBy({left:direction*((el.firstElementChild?.getBoundingClientRect().width??el.clientWidth)+12),behavior:window.matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"});
  }
  if(!articles.length)return null;
  return <section className={styles.related} aria-label="More articles">
    <div className={styles.relatedHeader}><h2>More Articles</h2><div><button type="button" aria-label="Previous articles" onClick={()=>move(-1)}>‹</button><button type="button" aria-label="Next articles" onClick={()=>move(1)}>›</button></div></div>
    <div className={styles.relatedTrack} ref={track} tabIndex={0} aria-label="Scrollable article cards">
      {articles.map(article=><Link key={article.key} href={article.href} className={styles.relatedCard}>
        <div className={styles.relatedCover}>{article.cover?<Image src={article.cover} alt="" width={400} height={124} style={{objectPosition:`${article.bannerPositionX??50}% ${article.bannerPosition??50}%`}} unoptimized loading="lazy"/>:<span>{article.type}</span>}</div>
        <div className={styles.relatedText}><small>{article.type} · v{article.version}</small><strong>{article.title}</strong><span>{patchDate(article.date)??"Development update"}</span><b>Read article →</b></div>
      </Link>)}
    </div>
  </section>;
}
