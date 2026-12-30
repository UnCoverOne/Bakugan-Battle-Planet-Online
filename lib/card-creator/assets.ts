import { fingerprintedAsset } from "../assets";
import { BAKUCORE_SYMBOLS, SYMBOL_ENTRIES, gameSymbolForToken, GAME_TEXT_TOKEN_PATTERN } from "../reference";
import { framePath, type Design, type StatRegion, type Template } from "./templates";
export const CREATOR_SYMBOLS = [...SYMBOL_ENTRIES, ...Object.values(BAKUCORE_SYMBOLS)];
export const symbolFor = gameSymbolForToken;
export function symbolPaths(text: string) {
  return Array.from(new Set(text.split(GAME_TEXT_TOKEN_PATTERN).map(token => symbolFor(token)?.asset).filter((asset): asset is string => !!asset)));
}
export function statSymbolAsset(region?: StatRegion) {
  return region?.suffixSymbol ? symbolFor(region.suffixSymbol)?.asset : undefined;
}
export function requiredAssets(design: Design, template: Template) {
  const statSymbols = [statSymbolAsset(template.bPower), statSymbolAsset(template.damage)].filter((asset): asset is string => !!asset);
  return Array.from(new Set([framePath(design.factions, template), ...template.overlays, ...statSymbols, ...design.effect.flatMap(run => symbolPaths(run.text))]));
}

const fonts = [
  ["CardCreatorHeading", "/assets/card-creator/fonts/Swiss721BT-Medium.ttf"],
  ["CardCreatorStat", "/assets/card-creator/fonts/HelveticaNeueLTPro-Bd.otf"],
  ["CardCreatorEffect", "/assets/card-creator/fonts/HelveticaNeueLTPro-Roman.otf"],
  ["CardCreatorCollection", "/assets/card-creator/fonts/HelveticaNeueLTPro-LtCn.otf"],
] as const;
let fontPromise: Promise<void> | undefined;
export function loadCardFonts() {
  if (!fontPromise) fontPromise = Promise.all(fonts.map(async ([family, path]) => {
    const face = new FontFace(family, `url("${fingerprintedAsset(path)}")`);
    return face.load();
  })).then(faces => { for (const face of faces) document.fonts.add(face); }).catch(error => {
    fontPromise = undefined;
    throw error;
  });
  return fontPromise;
}

export type ImageCache = Map<string, Promise<HTMLImageElement>>;
export function loadImage(cache: ImageCache, path: string) {
  const existing = cache.get(path);
  if (existing) return existing;
  const promise = new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("A card design asset could not be loaded."));
    image.src = fingerprintedAsset(path);
  }).catch(error => { cache.delete(path); throw error; });
  cache.set(path, promise);
  // Bound retained full-frame decodes; the active render retains its own references.
  if (cache.size > 32) cache.delete(cache.keys().next().value!);
  return promise;
}

export async function decodeArtwork(file: File): Promise<HTMLCanvasElement> {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 15 * 1024 * 1024) {
    throw new Error("Choose a PNG, JPEG or WebP image up to 15 MB.");
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth * image.naturalHeight > 40_000_000) {
      throw new Error("Choose an image with fewer than 40 million pixels.");
    }
    const scale = Math.min(1, 2048 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Image processing is unavailable.");
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally { URL.revokeObjectURL(url); }
}
