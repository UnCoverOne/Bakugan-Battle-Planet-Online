"use client";

import { useEffect, useId, useRef, useState } from "react";
import { LucideIcon, type LucideIconName } from "../design-system/LucideIcon";
import { compendiumNavigationLayout, compendiumNavigationSlots, type CompendiumSection } from "../../lib/compendium-navigation";
import styles from "./CompendiumNavigation.module.css";

const sections: Record<CompendiumSection, { label: string; accessibleLabel: string; icon: LucideIconName }> = {
  cards: { label: "Cards", accessibleLabel: "Cards", icon: "files" },
  cores: { label: "Cores", accessibleLabel: "BakuCores", icon: "hexagon" },
  glossary: { label: "Glossary", accessibleLabel: "Glossary", icon: "book-open" },
  rules: { label: "Rules", accessibleLabel: "Rules", icon: "scroll-text" },
  rulings: { label: "Rulings", accessibleLabel: "Rulings", icon: "scale" },
  mechanics: { label: "Mechanics", accessibleLabel: "Mechanics", icon: "sliders-horizontal" },
};

export function CompendiumNavigation({ active, onSelect, collection = false }: {
  collection?: boolean;
  active: CompendiumSection;
  onSelect: (section: CompendiumSection) => void;
}) {
  const nav = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const [slots, setSlots] = useState(6);
  const [open, setOpen] = useState(false);
  const { direct, overflow } = compendiumNavigationLayout(slots, collection);
  const overflowActive = overflow.includes(active);
  const menuOpen = open && overflow.length > 0;
  const activeSection = overflowActive ? sections[active] : null;

  useEffect(() => {
    const node = nav.current;
    if (!node || collection) return;
    const update = () => {
      setSlots(compendiumNavigationSlots(node.clientWidth));
      setOpen(false);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, [collection]);

  useEffect(() => {
    if (!menuOpen) return;
    const outside = (event: PointerEvent) => {
      if (!nav.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [menuOpen]);

  return (
    <nav ref={nav} className={styles.navigation} style={{ gridTemplateColumns: `repeat(${direct.length + Number(overflow.length > 0)}, minmax(0, 1fr))` }}
      data-collection={collection || undefined} aria-label={collection ? "Collection sections" : "Compendium sections"}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false); }}>
      {direct.map(id => {
        const { label, accessibleLabel, icon } = sections[id];
        return <button key={id} type="button" className={styles.button} aria-label={accessibleLabel}
          aria-current={active === id ? "page" : undefined} onClick={() => { setOpen(false); onSelect(id); }}>
          <LucideIcon name={icon} className={styles.icon}/>
          <span className={styles.label}>{label}</span>
        </button>;
      })}
      {overflow.length > 0 && <div className={styles.overflow}>
        <button ref={trigger} type="button" className={styles.button} aria-expanded={menuOpen} aria-controls={menuId}
          aria-current={overflowActive ? "page" : undefined}
          aria-label={activeSection ? activeSection.accessibleLabel + ", more Compendium sections" : "More Compendium sections"}
          onClick={() => setOpen(value => !value)}>
          <span className={styles.overflowIcon}><LucideIcon name={activeSection?.icon ?? "ellipsis"} className={styles.icon}/>
            <LucideIcon name="chevron-down" size={12}/></span>
          <span className={styles.label}>{activeSection?.label ?? "More"}</span>
        </button>
        <div id={menuId} className={styles.menu} hidden={!menuOpen}>
          {overflow.map(id => <button key={id} type="button" className={styles.menuItem} aria-current={active === id ? "page" : undefined}
            onClick={() => { setOpen(false); trigger.current?.focus(); onSelect(id); }}>
            <LucideIcon name={sections[id].icon} size={19}/>{sections[id].label}
          </button>)}
        </div>
      </div>}
    </nav>
  );
}
