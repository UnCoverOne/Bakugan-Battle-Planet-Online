"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { CompendiumSidebar, COMPENDIUM_SIDEBAR_ID } from "./CompendiumSidebar";
import { ContentsNavigation, type ContentsEntry } from "./ContentsNavigation";
import { LucideIcon } from "../design-system/LucideIcon";
import chrome from "./ReferenceChrome.module.css";
import toolbar from "./CompendiumToolbar.module.css";
import styles from "../../app/(workspace)/updates/page.module.css";

export function PatchArticleContents({ items, children }: { items: readonly ContentsEntry[]; children: ReactNode }) {
  const [mobile, setMobile] = useState(false);
  const [open, setOpen] = useState(false);
  const [desktopVisible, setDesktopVisible] = useState(true);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const query = window.matchMedia("(max-width: 900px)");
    const update = () => { setMobile(query.matches); setOpen(false); };
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  const close = useCallback(() => {
    if (window.matchMedia("(max-width: 900px)").matches) setOpen(false);
    else setDesktopVisible(false);
    trigger.current?.focus();
  }, []);
  const expanded = mobile ? open : desktopVisible;
  const showContents = items.length > 0;
  return <>
    {showContents && <div className={styles.contentsToolbar}>
      <button data-bb-control="button" ref={trigger} type="button" className={toolbar.action}
        aria-controls={COMPENDIUM_SIDEBAR_ID} aria-expanded={expanded}
        aria-haspopup={mobile ? "dialog" : undefined}
        aria-label={`${expanded ? "Hide" : "Show"} contents`}
        onClick={() => mobile ? setOpen(value => !value) : setDesktopVisible(value => !value)}>
        <LucideIcon name="list" /><span>Contents</span>
      </button>
    </div>}
    <div className={`${chrome.layout} ${styles.referenceLayout}`} data-sidebar-hidden={!desktopVisible || !showContents}>
      {showContents && <CompendiumSidebar as="nav" label="Contents" open={open} desktopVisible={desktopVisible}
        onClose={close} className={styles.contentsPanel}>
        <ContentsNavigation items={items} onNavigate={open ? close : undefined} activationOffset={150} />
      </CompendiumSidebar>}
      <article className={`${chrome.main} ${styles.article}`}>{children}</article>
    </div>
  </>;
}
