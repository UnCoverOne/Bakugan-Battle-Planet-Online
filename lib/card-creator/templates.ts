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
export function framePath(factions: readonly Faction[]) {
  const a = FACTIONS.indexOf(factions[0] ?? "Pyrus");
  const b = FACTIONS.indexOf(factions[1] ?? factions[0] ?? "Pyrus");
  return "/assets/card-creator/frames/" + frames[a][b] + ".webp";
}
export type Rect = { x: number; y: number; width: number; height: number };
export type TextRegion = Rect & { size: number; minSize: number; align?: CanvasTextAlign; color?: string; outline?: boolean };
export type Template = {
  id: string; label: string; width: number; height: number;
  artwork: Rect; overlays: readonly string[];
  name: TextRegion; type: TextRegion; energy?: TextRegion;
  bPower?: TextRegion; damage?: TextRegion; effect: TextRegion; collection: TextRegion;
};
const base: Omit<Template, "id" | "label"> = {
  width: CARD_WIDTH, height: CARD_HEIGHT,
  artwork: { x: 30, y: 120, width: 670, height: 610 },
  overlays: [],
  name: { x: 43, y: 31, width: 510, height: 89, size: 44, minSize: 24, outline: true },
  type: { x: 120, y: 670, width: 564, height: 53, size: 34, minSize: 22, outline: true },
  energy: { x: 622, y: 32, width: 67, height: 100, size: 58, minSize: 30, align: "center", outline: true },
  effect: { x: 49, y: 746, width: 634, height: 218, size: 35, minSize: 22, color: "#171717" },
  collection: { x: 350, y: 978, width: 349, height: 36, size: 19, minSize: 13, align: "right", outline: true },
};
// Register asset-backed templates here; stat regions and overlays are optional.
// Do not expose layouts that have no matching graphical assets.
export const TEMPLATES: readonly Template[] = [
  { ...base, id: "action", label: "Action" },
  { ...base, id: "hero", label: "Hero" },
];
export type ArtworkTransform = { zoom: number; x: number; y: number };
export const DEFAULT_TRANSFORM: ArtworkTransform = { zoom: 1, x: 0, y: 0 };
export type Design = {
  templateId: string; factions: Faction[]; name: string; energy: string;
  bPower: string; damage: string; effect: string; collection: string;
  effectSize: number; effectAlign: "left" | "center"; transform: ArtworkTransform;
};
export function defaultDesign(): Design {
  return { templateId: "action", factions: ["Pyrus"], name: "", energy: "0", bPower: "0", damage: "0", effect: "", collection: "", effectSize: 0, effectAlign: "left", transform: { ...DEFAULT_TRANSFORM } };
}
export function templateFor(id: string) { return TEMPLATES.find(t => t.id === id) ?? TEMPLATES[0]; }

export function artworkPlacement(region: Rect, imageWidth: number, imageHeight: number, transform: ArtworkTransform) {
  const scale = Math.max(region.width / imageWidth, region.height / imageHeight) * Math.max(1, Math.min(5, transform.zoom));
  const width = imageWidth * scale, height = imageHeight * scale;
  const maxX = Math.max(0, (width - region.width) / 2);
  const maxY = Math.max(0, (height - region.height) / 2);
  const x = Math.max(-maxX, Math.min(maxX, transform.x));
  const y = Math.max(-maxY, Math.min(maxY, transform.y));
  return { x: region.x + (region.width - width) / 2 + x, y: region.y + (region.height - height) / 2 + y, width, height, offsetX: x, offsetY: y };
}
