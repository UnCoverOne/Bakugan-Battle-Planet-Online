import { CARD_BY_ID, CORES } from "./data";
import type { PatchChange } from "./patch-notes-server";

export function patchElement(change: PatchChange) {
  if (!change.elementId) return null;
  if (change.type === "core") {
    const core = CORES.find(item => (item.catalogId || item.id) === change.elementId);
    return core ? { kind: "core" as const, core, name: core.name, href: "/compendium/cores?core=" + encodeURIComponent(change.elementId) } : null;
  }
  if (change.type !== "card" && change.type !== "bakugan") return null;
  const card = CARD_BY_ID.get(change.elementId);
  return card ? { kind: "card" as const, card, name: card.displayName || card.name, href: "/compendium?card=" + encodeURIComponent(change.elementId) } : null;
}
