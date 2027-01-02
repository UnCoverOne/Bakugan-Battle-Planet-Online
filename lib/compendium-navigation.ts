export const COMPENDIUM_SECTIONS = ["cards", "cores", "glossary", "rules", "rulings", "mechanics"] as const;
export type CompendiumSection = typeof COMPENDIUM_SECTIONS[number];

const sectionPaths: Record<CompendiumSection, string> = {
  cards: "/compendium", cores: "/compendium/cores", rules: "/compendium/rules",
  glossary: "/compendium/glossary", rulings: "/compendium/rulings", mechanics: "/compendium/mechanics",
};

export function isCompendiumSection(value: unknown): value is CompendiumSection {
  return typeof value === "string" && COMPENDIUM_SECTIONS.some(section => section === value);
}

/** Keep the most frequently used sections visible; reserve the last slot for overflow. */
export function compendiumNavigationSlots(width: number, collection = false): number {
  if (collection) return 2;
  return width >= 480 ? 6 : width >= 350 ? 5 : 4;
}

export function compendiumNavigationLayout(slots: number, collection = false) {
  const sections = collection ? COMPENDIUM_SECTIONS.slice(0, 2) : COMPENDIUM_SECTIONS;
  const directCount = sections.length <= slots ? sections.length : slots - 1;
  return { direct: sections.slice(0, directCount), overflow: sections.slice(directCount) };
}

/** Pathname remains authoritative after native history writes and back/forward. */
export function compendiumLocation(pathname: string | null, initialSegments: readonly string[] = []) {
  const segments = pathname && /^\/compendium(?:\/|$)/.test(pathname)
    ? pathname.slice("/compendium".length).split("/").filter(Boolean)
    : initialSegments;
  const first = segments[0];
  const section: CompendiumSection = isCompendiumSection(first) ? first : "cards";
  return { section };
}

/** Transfer only the shared search; filters, paging and inspectors belong to their section. */
export function compendiumSectionHref(section: CompendiumSection, query: string) {
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  return sectionPaths[section] + (params.size ? `?${params}` : "");
}

export function isCompendiumSectionChange(previous: string | null, current: string) {
  return previous !== current && Boolean(previous && /^\/compendium(?:\/|$)/.test(previous)) && /^\/compendium(?:\/|$)/.test(current);
}
