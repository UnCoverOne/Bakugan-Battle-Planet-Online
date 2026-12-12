import styles from "./Playmat.module.css";

/** Stable catalogue IDs are cosmetic preferences, never match state. */
export const DEFAULT_PLAYMAT_ID = "classic-red";
export const PLAYMATS = [
  { id: DEFAULT_PLAYMAT_ID, name: "Classic Red", className: styles.classicRed },
] as const;

export function Playmat({ playmatId }: { playmatId?: string }) {
  const selected = PLAYMATS.find((entry) => entry.id === playmatId) ?? PLAYMATS[0];
  return <div aria-hidden="true" data-playmat-id={selected.id} className={`${styles.playmat} ${selected.className}`} />;
}
