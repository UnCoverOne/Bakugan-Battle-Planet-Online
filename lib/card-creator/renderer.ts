import { statSymbolAsset, symbolFor } from "./assets";
import { artworkPlacement, cardNameShadow, cardTypeColor, framePath, type Design, type StatRegion, type Template, type TextRegion, type TextShadow } from "./templates";
type Assets = ReadonlyMap<string, HTMLImageElement>;
type Piece = { text: string; font: string; width: number; image?: HTMLImageElement; imageHeight?: number };

/** Render a crisp expanded silhouette, then composite it once at faction opacity. */
function drawSolidTextShadow(ctx: CanvasRenderingContext2D, value: string, region: TextRegion, x: number, y: number, shadow: TextShadow) {
  if (!value) return;
  const padding = Math.ceil(shadow.spread + Math.max(Math.abs(shadow.offsetX), Math.abs(shadow.offsetY)) + 1);
  const layer = document.createElement("canvas");
  layer.width = Math.ceil(region.width + padding * 2);
  layer.height = Math.ceil(region.height + padding * 2);
  const mask = layer.getContext("2d");
  if (!mask) return;
  mask.font = ctx.font;
  mask.textAlign = ctx.textAlign;
  mask.textBaseline = ctx.textBaseline;
  mask.fillStyle = shadow.color;
  mask.strokeStyle = shadow.color;
  mask.lineWidth = shadow.spread * 2;
  mask.lineJoin = "round";
  const localX = x - region.x + padding + shadow.offsetX;
  const localY = y - region.y + padding + shadow.offsetY;
  if (shadow.spread > 0) mask.strokeText(value, localX, localY);
  mask.fillText(value, localX, localY);
  ctx.save();
  ctx.globalAlpha *= shadow.opacity;
  ctx.drawImage(layer, region.x - padding, region.y - padding);
  ctx.restore();
}

function fitSingle(ctx: CanvasRenderingContext2D, value: string, region: TextRegion, family: string, shadow?: TextShadow) {
  ctx.save();
  let size = region.size;
  const setFont = () => { ctx.font = `${size}px "${family}"`; };
  setFont();
  while (size > region.minSize && ctx.measureText(value).width > region.width) { size--; setFont(); }
  const overflow = ctx.measureText(value).width > region.width;
  ctx.textAlign = region.align ?? "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = region.color ?? "#fff";
  ctx.strokeStyle = "#191919";
  ctx.lineWidth = Math.max(1, size * .055);
  ctx.lineJoin = "round";
  const x = region.x + (region.align === "right" ? region.width : region.align === "center" ? region.width / 2 : 0);
  const y = region.y + region.height / 2;
  if (shadow) drawSolidTextShadow(ctx, value, region, x, y, shadow);
  ctx.beginPath(); ctx.rect(region.x, region.y, region.width, region.height); ctx.clip();
  if (region.outline) ctx.strokeText(value, x, y);
  ctx.fillText(value, x, y);
  ctx.restore();
  return overflow;
}
/** Positive modifiers always print a plus; zero is unsigned and incomplete input stays blank. */
function formatStatAmount(value: string) {
  if (!/^[+-]?\d+$/.test(value.trim())) return "";
  const amount = Number(value);
  return amount > 0 ? "+" + amount : String(amount);
}

/** Fit the amount and its configured trailing symbol as one centred, proportional group. */
function fitStat(ctx: CanvasRenderingContext2D, value: string, region: StatRegion, assets: Assets) {
  if (!value.trim()) return false;
  if (!region.suffixSymbol) return fitSingle(ctx, value, region, "CardCreatorStat");
  const path = statSymbolAsset(region);
  const image = path && assets.get(path);
  if (!image || !image.naturalWidth || !image.naturalHeight) throw new Error("Card stat symbol is unavailable.");

  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const ratio = image.naturalWidth / image.naturalHeight;
  let size = region.size;
  const measure = () => {
    ctx.font = `${size}px "CardCreatorStat"`;
    const metrics = ctx.measureText(value);
    const textWidth = metrics.width;
    // Match the visible glyph bounds, not the larger font em square.
    const ascent = metrics.actualBoundingBoxAscent;
    const descent = metrics.actualBoundingBoxDescent;
    const imageHeight = ascent + descent;
    const imageWidth = imageHeight * ratio;
    const gap = size * .12;
    const outlineWidth = region.outline ? Math.max(1, size * .055) : 0;
    return { textWidth, ascent, descent, imageHeight, imageWidth, gap, outlineWidth, width: textWidth + gap + imageWidth + outlineWidth };
  };
  let group = measure();
  while (size > region.minSize && group.width > region.width) { size--; group = measure(); }
  const overflow = group.width > region.width;
  const left = region.x + (region.align === "right" ? region.width - group.width : region.align === "center" ? (region.width - group.width) / 2 : 0);
  const x = left + group.outlineWidth / 2;
  const y = region.y + region.height / 2 + (group.ascent - group.descent) / 2;
  ctx.beginPath(); ctx.rect(region.x, region.y, region.width, region.height); ctx.clip();
  ctx.fillStyle = region.color ?? "#fff";
  ctx.strokeStyle = "#191919";
  ctx.lineWidth = Math.max(1, group.outlineWidth);
  ctx.lineJoin = "round";
  if (region.outline) ctx.strokeText(value, x, y);
  ctx.fillText(value, x, y);
  ctx.drawImage(image, x + group.textWidth + group.gap, y - group.ascent, group.imageWidth, group.imageHeight);
  ctx.restore();
  return overflow;
}
function effectLines(ctx: CanvasRenderingContext2D, text: string, size: number, width: number, assets: Assets) {
  let bold = false, italic = false, lineWidth = 0;
  const lines: Piece[][] = [[]];
  const next = () => { lines.push([]); lineWidth = 0; };
  const append = (piece: Piece) => {
    if (lineWidth + piece.width > width && lineWidth > 0) next();
    if (!lineWidth && /^ +$/.test(piece.text) && !piece.image) return;
    lines[lines.length - 1].push(piece); lineWidth += piece.width;
  };
  for (const token of text.replace(/\r\n?/g, "\n").split(/(\*\*|\*|\[[^\]\n]+\]|<[^<>\n]+>|\n|[^\S\n]+|[^\s*\[<]+)/g).filter(Boolean)) {
    if (token === "**") { bold = !bold; continue; }
    if (token === "*") { italic = !italic; continue; }
    if (token === "\n") { next(); continue; }
    const font = `${italic ? "italic " : ""}${bold ? "bold " : ""}${size}px "CardCreatorEffect"`;
    ctx.font = font;
    const symbol = symbolFor(token);
    const image = symbol && assets.get(symbol.asset);
    if (image) {
      // Symbols use a font-size height, proportional width and an even vertical centre.
      const ratio = image.naturalWidth > 0 && image.naturalHeight > 0 ? image.naturalWidth / image.naturalHeight : 1;
      const imageHeight = Math.min(size, width / ratio);
      append({ text: token, font, width: imageHeight * ratio, imageHeight, image });
      continue;
    }
    const value = /^\s+$/.test(token) ? " " : token;
    const measured = ctx.measureText(value).width;
    if (measured <= width) append({ text: value, font, width: measured });
    else for (const char of Array.from(value)) append({ text: char, font, width: ctx.measureText(char).width });
  }
  return lines;
}
function drawEffects(ctx: CanvasRenderingContext2D, design: Design, region: TextRegion, assets: Assets) {
  ctx.save();
  let size = design.effectSize || region.size;
  let lines = effectLines(ctx, design.effect, size, region.width, assets);
  const lineHeight = () => size; // 100% of the current font size.
  const fits = () => lines.length * lineHeight() <= region.height;
  while (!design.effectSize && size > region.minSize && !fits()) {
    size--; lines = effectLines(ctx, design.effect, size, region.width, assets);
  }
  const overflow = !fits();
  ctx.beginPath(); ctx.rect(region.x, region.y, region.width, region.height); ctx.clip();
  ctx.fillStyle = region.color ?? "#171717"; ctx.textBaseline = "middle"; ctx.textAlign = "left";
  lines.forEach((line, index) => {
    const lineWidth = line.reduce((sum, p) => sum + p.width, 0);
    let x = region.x + (design.effectAlign === "center" ? (region.width - lineWidth) / 2 : 0);
    const y = region.y + lineHeight() / 2 + index * lineHeight();
    for (const piece of line) {
      ctx.font = piece.font;
      if (piece.image) {
        const height = piece.imageHeight ?? size;
        ctx.drawImage(piece.image, x, y - height / 2, piece.width, height);
      }
      else ctx.fillText(piece.text, x, y);
      x += piece.width;
    }
  });
  ctx.restore();
  return overflow;
}

/** One native-coordinate renderer owns both preview and exported pixels. */
export function renderCard(canvas: HTMLCanvasElement, design: Design, template: Template, artwork: HTMLCanvasElement | null, assets: Assets): string | null {
  if (canvas.width !== template.width) canvas.width = template.width;
  if (canvas.height !== template.height) canvas.height = template.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Card rendering is unavailable.");
  const frame = assets.get(framePath(design.factions, template));
  if (!frame) throw new Error("Card frame is unavailable.");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  const region = template.artwork;
  ctx.beginPath(); ctx.rect(region.x, region.y, region.width, region.height); ctx.clip();
  if (artwork) {
    ctx.fillStyle = "#252a32"; ctx.fillRect(region.x, region.y, region.width, region.height);
    const p = artworkPlacement(region, artwork.width, artwork.height, design.transform);
    ctx.drawImage(artwork, p.x, p.y, p.width, p.height);
  }
  ctx.restore();
  ctx.drawImage(frame, 0, 0, template.width, template.height);
  for (const path of template.overlays) {
    const overlay = assets.get(path);
    if (!overlay) throw new Error("Card overlay is unavailable.");
    ctx.drawImage(overlay, 0, 0, template.width, template.height);
  }
  const statColor = cardTypeColor(design.factions);
  const overflow = [
    fitSingle(ctx, design.name, template.name, "CardCreatorHeading", cardNameShadow(design.factions)) && "card name",
    template.type && fitSingle(ctx, template.printedLabel ?? template.label, { ...template.type, color: cardTypeColor(design.factions) }, "CardCreatorHeading") && "card type",
    template.energy && fitSingle(ctx, design.energy, template.energy, "CardCreatorHeading") && "energy cost",
    template.bPower && fitStat(ctx, formatStatAmount(design.bPower), { ...template.bPower, color: statColor }, assets) && "B-Power",
    template.damage && fitStat(ctx, formatStatAmount(design.damage), { ...template.damage, color: statColor }, assets) && "damage",
    drawEffects(ctx, design, template.effect, assets) && "effect text",
    fitSingle(ctx, design.collection.trim(), template.collection, "CardCreatorCollection") && "collection information",
  ].filter(Boolean);
  return overflow.length ? `Reduce the ${overflow.join(", ")} to fit the card.` : null;
}

export type OutputFormat = "webp" | "png";
export async function downloadCard(canvas: HTMLCanvasElement, design: Design, format: OutputFormat) {
  const mime = `image/${format}`;
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(result => result ? resolve(result) : reject(new Error("Could not encode the card.")), mime, format === "webp" ? 0.95 : undefined));
  if (blob.type !== mime) throw new Error("This browser cannot encode WebP. Choose PNG instead.");
  const filename = design.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80) || "custom-card";
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  try { link.href = url; link.download = `${filename}.${format}`; document.body.appendChild(link); link.click(); }
  finally { link.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 10_000); }
}
