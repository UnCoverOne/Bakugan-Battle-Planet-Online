/** Old persisted URLs remain valid without publishing duplicate image files. */
const renamedAssets: Readonly<Record<string, string>> = {
  "/assets/aquos.png": "/assets/factions/aquos.png",
  "/assets/darkus.png": "/assets/factions/darkus.png",
  "/assets/pyrus.png": "/assets/factions/pyrus.png",
  "/assets/ventus.png": "/assets/factions/ventus.png",
  "/assets/logo.png": "/assets/branding/logo.png",
  "/assets/card-back.png": "/assets/cards/card-back.png",
  "/assets/burst.jpg": "/assets/effects/burst.jpg",
  "/assets/playmat.webp": "/assets/playmats/default.webp",
  "/assets/playmat-pyrus.webp": "/assets/playmats/pyrus.webp",
  "/assets/home/Background Art 1.webp": "/assets/backgrounds/home/background-art-1.webp",
  "/assets/home/Background%20Art%201.webp": "/assets/backgrounds/home/background-art-1.webp",
  "/assets/home/Dragonoid Hero Art.webp": "/assets/backgrounds/home/dragonoid-hero-art.webp",
  "/assets/home/Dragonoid%20Hero%20Art.webp": "/assets/backgrounds/home/dragonoid-hero-art.webp",
  "/assets/home/Red Gradient.webp": "/assets/backgrounds/home/red-gradient.webp",
  "/assets/home/Red%20Gradient.webp": "/assets/backgrounds/home/red-gradient.webp"
};

export function canonicalAssetPath(source: string): string {
  if (!source.startsWith("/assets/")) return source;
  const boundary = source.search(/[?#]/);
  const path = boundary < 0 ? source : source.slice(0, boundary);
  const suffix = boundary < 0 ? "" : source.slice(boundary);
  const renamed = renamedAssets[path];
  if (renamed) return renamed + suffix;
  return path
    .replace(/^\/assets\/cards\/(full|thumb)\/(\d+\.webp)$/, "/assets/cards/sets/bb/$1/bb-$2")
    .replace(/^\/assets\/core-backs\//, "/assets/bakucores/backs/full/")
    .replace(/^\/assets\/cores\/full\//, "/assets/bakucores/sets/bb/full/")
    .replace(/^\/assets\/cores\/armored-alliance\//, "/assets/bakucores/sets/aa/full/")
    .replace(/^\/assets\/cores\/240px-BKC_(\d+)\.png$/, "/assets/bakucores/sets/bb/thumb/bkc-$1.png") + suffix;
}
