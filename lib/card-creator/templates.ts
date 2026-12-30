import type { EffectRun } from "./effect-text";
export const CARD_WIDTH = 731;
export const CARD_HEIGHT = 1026;
export const FACTIONS = ["Pyrus", "Aquos", "Ventus", "Haos", "Aurelus", "Darkus"] as const;
export type Faction = typeof FACTIONS[number];
const frames = [
  ["Py", "PyAq", "PyVe", "HaPy", "PyAu", "PyDa"],
  ["PyAq", "Aq", "AqVe", "AqHa", "AqAu", "DaAq"],
  ["PyVe", "AqVe", "Ve", "VeHa", "VeAu", "DaVe"],
  ["HaPy", "AqHa", "VeHa", "Ha", "HaAu", "DaHa"],
  ["PyAu", "AqAu", "VeAu", "HaAu", "Au", "DaAu"],
  ["PyDa", "DaAq", "DaVe", "DaHa", "DaAu", "Da"],
] as const;
function frameCode(factions: readonly Faction[]) {
  const a = FACTIONS.indexOf(factions[0] ?? "Pyrus");
  const b = FACTIONS.indexOf(factions[1] ?? factions[0] ?? "Pyrus");
  return frames[a][b];
}
export function factionsForTemplate(factions: readonly Faction[], template: Template): Faction[] {
  return factions.length ? factions.slice(0, template.maxFactions) : ["Pyrus"];
}
export function framePath(factions: readonly Faction[], template: Template) {
  return "/assets/card-creator/frames/" + frameCode(factionsForTemplate(factions, template)) + template.frameSuffix + ".webp";
}

/** The leading faction code identifies the header background, independent of selection order. */
const nameShadowByPrefix = {
  Py: { color: "#e52e2e", opacity: 0.4 },
  Da: { color: "#5a5a5a", opacity: 0.4 },
  Aq: { color: "#476bb3", opacity: 0.4 },
  Ve: { color: "#2ee589", opacity: 0.4 },
  Ha: { color: "#0a0a0a", opacity: 0.9 },
  Au: { color: "#4d4d4d", opacity: 0.9 },
} as const;
export type TextShadow = { color: string; opacity: number; spread: number; offsetX: number; offsetY: number };
export function cardNameShadow(factions: readonly Faction[]): TextShadow {
  const prefix = frameCode(factions).slice(0, 2) as keyof typeof nameShadowByPrefix;
  return { ...nameShadowByPrefix[prefix], spread: 2, offsetX: 0, offsetY: 1 };
}
/** The card-type strip starts in the same leading faction as the name header. */
export function cardTypeColor(factions: readonly Faction[]): string {
  return frameCode(factions).startsWith("Da") ? "#d9d9d9" : "#171717";
}
export type Rect = { x: number; y: number; width: number; height: number };
export type TextRegion = Rect & { size: number; minSize: number; align?: CanvasTextAlign; color?: string; outline?: boolean };
export type StatRegion = TextRegion & { suffixSymbol?: string };
export type Template = {
  id: string; label: string; printedLabel?: string; width: number; height: number;
  maxFactions: 1 | 2; frameSuffix: string;
  artwork: Rect; overlays: readonly string[];
  name: TextRegion; type?: TextRegion; energy?: TextRegion;
  bPower?: StatRegion; damage?: StatRegion; effect: TextRegion; collection: TextRegion;
};
const base: Omit<Template, "id" | "label"> = {
  width: CARD_WIDTH, height: CARD_HEIGHT,
  maxFactions: 2, frameSuffix: "",
  artwork: { x: 30, y: 120, width: 670, height: 610 },
  overlays: [],
  name: { x: 51, y: 33, width: 510, height: 89, size: 50, minSize: 24, color: "#d9d9d9" },
  type: { x: 134, y: 670, width: 564, height: 53, size: 36, minSize: 22, color: "#171717" },
  energy: { x: 614, y: 40, width: 67, height: 100, size: 46, minSize: 30, align: "center", color: "#d9d9d9", outline: true },
  effect: { x: 49, y: 746, width: 634, height: 218, size: 37, minSize: 22, color: "#171717" },
  collection: { x: 350, y: 978, width: 349, height: 36, size: 21, minSize: 13, align: "right", color: "#d9d9d9" },
};
// Register asset-backed templates here; stat regions and overlays are optional.
// Do not expose layouts that have no matching graphical assets.
export const TEMPLATES: readonly Template[] = [
  { ...base, id: "action", label: "Action", printedLabel: "Baku-Action" },
  { ...base, id: "hero", label: "Hero", printedLabel: "Baku-Hero" },
  {
    ...base, id: "baku-gear", label: "Baku-Gear", maxFactions: 1, frameSuffix: " Gear",
    artwork: { x: 30, y: 120, width: 670, height: 415 },
    type: undefined, // The supplied Baku-Gear frames already contain their printed type.
    effect: { ...base.effect, x: 49, y: 610, width: 634, height: 215 },
    collection: { ...base.collection, color: "#171717" },
    bPower: { x: 42, y: 863, width: 217, height: 84, size: 46, minSize: 24, align: "center", color: "#171717", suffixSymbol: "[B]" },
    damage: { x: 463, y: 863, width: 217, height: 84, size: 46, minSize: 24, align: "center", color: "#171717", suffixSymbol: "[Damage Rating]" },
  },
];
export type ArtworkTransform = { zoom: number; x: number; y: number };
export const ARTWORK_MIN_ZOOM = 1;
export const ARTWORK_MAX_ZOOM = 5;
export const DEFAULT_TRANSFORM: ArtworkTransform = { zoom: ARTWORK_MIN_ZOOM, x: 0, y: 0 };

/** Keep fractional transforms for rendering; expose only valid integer percentages to controls. */
export function clampArtworkZoom(zoom: number) {
  return Math.max(ARTWORK_MIN_ZOOM, Math.min(ARTWORK_MAX_ZOOM, zoom));
}
export function artworkZoomPercent(zoom: number) {
  return Math.round(clampArtworkZoom(zoom) * 100);
}

/** Zoom around an artwork-relative anchor, optionally moving it with a pinch gesture. */
export function zoomArtworkAt(transform: ArtworkTransform, zoom: number, anchor: { x: number; y: number }, nextAnchor = anchor): ArtworkTransform {
  const nextZoom = clampArtworkZoom(zoom);
  const ratio = nextZoom / clampArtworkZoom(transform.zoom);
  return {
    zoom: nextZoom,
    x: nextAnchor.x - (anchor.x - transform.x) * ratio,
    y: nextAnchor.y - (anchor.y - transform.y) * ratio,
  };
}
export type Design = {
  templateId: string; factions: Faction[]; name: string; energy: string;
  bPower: string; damage: string; effect: EffectRun[]; collection: string;
  effectSize: number; effectAlign: "left" | "center"; transform: ArtworkTransform;
};
export function defaultDesign(): Design {
  return { templateId: "action", factions: ["Pyrus"], name: "", energy: "", bPower: "", damage: "", effect: [], collection: "", effectSize: 0, effectAlign: "left", transform: { ...DEFAULT_TRANSFORM } };
}
export function templateFor(id: string) { return TEMPLATES.find(t => t.id === id) ?? TEMPLATES[0]; }

export function artworkPlacement(region: Rect, imageWidth: number, imageHeight: number, transform: ArtworkTransform) {
  const scale = Math.max(region.width / imageWidth, region.height / imageHeight) * clampArtworkZoom(transform.zoom);
  const width = imageWidth * scale, height = imageHeight * scale;
  const maxX = Math.max(0, (width - region.width) / 2);
  const maxY = Math.max(0, (height - region.height) / 2);
  const x = Math.max(-maxX, Math.min(maxX, transform.x));
  const y = Math.max(-maxY, Math.min(maxY, transform.y));
  return { x: region.x + (region.width - width) / 2 + x, y: region.y + (region.height - height) / 2 + y, width, height, offsetX: x, offsetY: y };
}

/** Clamp once at the shared crop boundary so every interaction matches export geometry. */
export function constrainArtworkTransform(region: Rect, imageWidth: number, imageHeight: number, transform: ArtworkTransform): ArtworkTransform {
  const placement = artworkPlacement(region, imageWidth, imageHeight, transform);
  return { zoom: clampArtworkZoom(transform.zoom), x: placement.offsetX, y: placement.offsetY };
}
