"use client";

import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ChangeEvent, type PointerEvent as ReactPointerEvent } from "react";
import { useRouter } from "next/navigation";
import { LucideIcon, type LucideIconName } from "../design-system/LucideIcon";
import { useConfirmation } from "../application/ConfirmationProvider";
import { fingerprintedAsset } from "../../lib/assets";
import { decodeArtwork, loadCardFonts, loadImage, requiredAssets, type ImageCache } from "../../lib/card-creator/assets";
import { artworkPlacement, constrainArtworkTransform, zoomArtworkAt, artworkZoomPercent, DEFAULT_TRANSFORM, defaultDesign, FACTIONS, factionsForTemplate, TEMPLATES, templateFor, type Design, type Faction, type ArtworkTransform } from "../../lib/card-creator/templates";
import { downloadCard, renderCard, type OutputFormat } from "../../lib/card-creator/renderer";
import { CreatorDialog, InspectionDialog } from "./CreatorDialog";
import { ArtworkControls } from "./ArtworkControls";
import styles from "./CardCreator.module.css";

const CardEffectEditor = lazy(() => import("./CardEffectEditor"));

const sections = ["Details", "Artwork", "Effect", "Collection"] as const;
type Section = typeof sections[number];
type Resources = { key: string; images: Map<string, HTMLImageElement> };
type Point = { x: number; y: number };
const mobileEditorQuery = "(max-width: 850px), (max-height: 500px) and (hover: none) and (pointer: coarse)";
const sectionIcons: Record<Section, LucideIconName> = { Details: "sliders-horizontal", Artwork: "image", Effect: "file-pen-line", Collection: "layers" };

function NumberField({ label, value, onChange, step = 1, modifier = false }: { label: string; value: string; onChange: (value: string) => void; step?: number; modifier?: boolean }) {
  const minimum = modifier ? -99999 : 0;
  const clamp = (amount: number) => Math.min(99999, Math.max(minimum, amount));
  const change = (delta: number) => onChange(String(clamp((Number(value) || 0) + delta)));
  const edit = (raw: string) => {
    const next = raw.toUpperCase();
    if (next === "" || (modifier && (next === "+" || next === "-")) || (!modifier && next === "X")) {
      onChange(next);
      return;
    }
    if (!(modifier ? /^[+-]?\d+$/ : /^\d+$/).test(next)) return;
    const amount = Number(next);
    onChange(!modifier || amount < minimum || amount > 99999 ? String(clamp(amount)) : next);
  };
  return <div className={styles.numberRow}>
    <label htmlFor={"creator-" + label.replace(/\s+/g, "-")}>{label}</label>
    <div data-bb-control="stepper" className={styles.stepper}>
      <button className="bb-button" type="button" aria-label={"Decrease " + label} onClick={() => change(-step)}><LucideIcon name="minus" size={16}/></button>
      <input id={"creator-" + label.replace(/\s+/g, "-")} className="bb-field" type="text" inputMode="text" value={value}
        placeholder={modifier ? "+ / -" : "0 or X"}
        title={modifier ? "Positive or negative modifier" : "Non-negative number or X"}
        onChange={event => edit(event.target.value)}
        onBlur={() => {
          if (value === "+" || value === "-") onChange("");
          else if (modifier && value && Number(value) === 0 && value !== "0") onChange("0");
        }} />
      <button className="bb-button" type="button" aria-label={"Increase " + label} onClick={() => change(step)}><LucideIcon name="plus" size={16}/></button>
    </div>
  </div>;
}

export function CardCreator() {
  const router = useRouter(), confirm = useConfirmation();
  const [design, setDesign] = useState(defaultDesign);
  const [artwork, setArtwork] = useState<HTMLCanvasElement | null>(null);
  const [artName, setArtName] = useState("");
  const [section, setSection] = useState<Section>("Details");
  const [mobile, setMobile] = useState(false);
  const [compact, setCompact] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [inspectionOpen, setInspectionOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [cropGuide, setCropGuide] = useState(true);
  const [format, setFormat] = useState<OutputFormat>("webp");
  const [resources, setResources] = useState<Resources | null>(null);
  const [assetError, setAssetError] = useState("");
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState("");
  const [overflow, setOverflow] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [decoding, setDecoding] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const editingPanel = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const inspectionCanvas = useRef<HTMLCanvasElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [effectEditorRevision, setEffectEditorRevision] = useState(0);
  const imageCache = useRef<ImageCache>(new Map());
  const imageGeneration = useRef(0);
  const revision = useRef(0);
  const pointers = useRef(new Map<number, Point>());
  const gestureTransform = useRef(design.transform);
  const artworkMode = !mobile || section === "Artwork";
  const template = templateFor(design.templateId);
  const assetKey = requiredAssets(design, template).join("|");
  const placement = artwork ? artworkPlacement(template.artwork, artwork.width, artwork.height, design.transform) : null;
  const maxX = placement ? Math.max(0, (placement.width - template.artwork.width) / 2) : 0;
  const maxY = placement ? Math.max(0, (placement.height - template.artwork.height) / 2) : 0;
  const ready = resources?.key === assetKey && !assetError;
  const canExport = Boolean(ready && !overflow && !busy && !decoding);

  const update = useCallback((patch: Partial<Design>) => {
    if (patch.transform) gestureTransform.current = patch.transform;
    revision.current++;
    setError(""); setDirty(true);
    setDesign(previous => ({ ...previous, ...patch }));
  }, []);
  const changeTransform = useCallback((transform: ArtworkTransform) => {
    if (!artwork) return;
    const next = constrainArtworkTransform(template.artwork, artwork.width, artwork.height, transform);
    const previous = gestureTransform.current;
    if (next.zoom === previous.zoom && next.x === previous.x && next.y === previous.y) return;
    update({ transform: next });
  }, [artwork, template, update]);
  useEffect(() => {
    const media = window.matchMedia(mobileEditorQuery);
    const viewport = window.visualViewport;
    let baseline = 0, previousWidth = 0, frame = 0;
    const measure = () => {
      const height = viewport?.height ?? window.innerHeight;
      const width = window.innerWidth;
      const focused = document.activeElement;
      const typing = focused instanceof HTMLElement && (focused.matches("textarea,input:not([type=range]):not([type=button]):not([type=file])") || focused.isContentEditable);
      if (width !== previousWidth) { baseline = height; previousWidth = width; }
      if (!typing || height > baseline) baseline = Math.max(baseline, height);
      setMobile(media.matches);
      setKeyboardOpen(media.matches && typing && (baseline - height > 100 || window.innerHeight - height > 100));
      root.current?.style.setProperty("--creator-viewport", Math.round(height) + "px");
      root.current?.style.setProperty("--creator-viewport-top", Math.round(viewport?.offsetTop ?? 0) + "px");
      root.current?.style.setProperty("--creator-viewport-bottom", Math.max(0, Math.round(window.innerHeight - height - (viewport?.offsetTop ?? 0))) + "px");
    };
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(measure); };
    measure();
    media.addEventListener("change", schedule);
    window.addEventListener("resize", schedule);
    viewport?.addEventListener("resize", schedule);
    viewport?.addEventListener("scroll", schedule);
    document.addEventListener("focusin", schedule);
    document.addEventListener("focusout", schedule);
    return () => {
      cancelAnimationFrame(frame);
      media.removeEventListener("change", schedule);
      window.removeEventListener("resize", schedule);
      viewport?.removeEventListener("resize", schedule);
      viewport?.removeEventListener("scroll", schedule);
      document.removeEventListener("focusin", schedule);
      document.removeEventListener("focusout", schedule);
    };
  }, []);
  useEffect(() => {
    if (!artworkMode) pointers.current.clear();
  }, [artworkMode]);
  useEffect(() => {
    let active = true;
    const cache = imageCache.current;
    const paths = assetKey.split("|");
    Promise.all([loadCardFonts(), Promise.all(paths.map(async path => [path, await loadImage(cache, path)] as const))])
      .then(([, images]) => {
        if (active) { setResources({ key: assetKey, images: new Map(images) }); setAssetError(""); }
      }).catch(() => { if (active) setAssetError("Could not load the card graphics or fonts. Try again."); });
    return () => { active = false; };
  }, [assetKey, retry]);

  useEffect(() => {
    if (!ready || !resources || !canvas.current) return;
    const frame = requestAnimationFrame(() => {
      if (!canvas.current) return;
      try {
        setOverflow(renderCard(canvas.current, design, template, artwork, resources.images));
        if (inspectionOpen && inspectionCanvas.current) {
          const context = inspectionCanvas.current.getContext("2d");
          if (context) {
            context.clearRect(0, 0, template.width, template.height);
            context.drawImage(canvas.current, 0, 0);
          }
        }
      }
      catch { setAssetError("Could not render the card. Try again."); }
    });
    return () => cancelAnimationFrame(frame);
  }, [ready, resources, design, template, artwork, inspectionOpen]);

  useEffect(() => {
    const unload = (event: BeforeUnloadEvent) => { if (dirty) { event.preventDefault(); event.returnValue = ""; } };
    const leave = (event: MouseEvent) => {
      if (!dirty || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(link instanceof HTMLAnchorElement) || link.download || link.target === "_blank") return;
      const url = new URL(link.href);
      if (url.origin === location.origin && url.pathname === location.pathname) return;
      if (url.origin !== location.origin) return; // handled by beforeunload
      event.preventDefault(); event.stopPropagation();
      void confirm({ title: "Discard card?", consequence: "Your current card is not saved. Leave the Card Creator?", confirmLabel: "Leave" }).then(ok => { if (ok) { setDirty(false); router.push(url.pathname + url.search + url.hash); } });
    };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", leave, true);
    return () => { window.removeEventListener("beforeunload", unload); document.removeEventListener("click", leave, true); };
  }, [dirty, confirm, router]);
  useEffect(() => () => { imageGeneration.current++; }, []);
  useEffect(() => {
    const target = canvas.current;
    if (!target || !artwork || !artworkMode) return;
    const wheel = (event: WheelEvent) => {
      const rect = target.getBoundingClientRect();
      const x = (event.clientX - rect.left) * template.width / rect.width;
      const y = (event.clientY - rect.top) * template.height / rect.height;
      const region = template.artwork;
      if (x < region.x || x > region.x + region.width || y < region.y || y > region.y + region.height) return;
      if (event.deltaY === 0) return;
      event.preventDefault();
      const transform = gestureTransform.current;
      const anchor = { x: x - region.x - region.width / 2, y: y - region.y - region.height / 2 };
      changeTransform(zoomArtworkAt(transform, transform.zoom * (event.deltaY < 0 ? 1.1 : 1 / 1.1), anchor));
    };
    target.addEventListener("wheel", wheel, { passive: false });
    return () => target.removeEventListener("wheel", wheel);
  }, [artwork, template, artworkMode, changeTransform]);

  function selectFaction(faction: Faction) {
    const previous = design.factions;
    if (template.maxFactions === 1) {
      if (previous[0] !== faction) update({ factions: [faction] });
      return;
    }
    if (previous.includes(faction)) {
      if (previous.length > 1) update({ factions: previous.filter(item => item !== faction) });
    } else update({ factions: previous.length === 2 ? [previous[0], faction] : [...previous, faction] });
  }
  async function importArtwork(file?: File) {
    if (!file) return;
    const generation = ++imageGeneration.current;
    setDecoding(true); setError("");
    try {
      const decoded = await decodeArtwork(file);
      if (generation !== imageGeneration.current) return;
      pointers.current.clear(); setCropGuide(true); setArtwork(decoded); setArtName(file.name); update({ transform: { ...DEFAULT_TRANSFORM } });
      if (mobile) { setSection("Artwork"); if (editingPanel.current) editingPanel.current.scrollTop = 0; }
    } catch (reason) {
      if (generation === imageGeneration.current) setError(reason instanceof Error ? reason.message : "Could not read the artwork.");
    } finally { if (generation === imageGeneration.current) setDecoding(false); }
  }
  function point(event: ReactPointerEvent<HTMLCanvasElement>): Point {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: (event.clientX - rect.left) * template.width / rect.width, y: (event.clientY - rect.top) * template.height / rect.height };
  }
  function pointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!artworkMode) return;
    const p = point(event), region = template.artwork;
    if (p.x < region.x || p.x > region.x + region.width || p.y < region.y || p.y > region.y + region.height) return;
    if (event.button !== 0) return;
    if (!artwork) { input.current?.click(); return; }
    if (pointers.current.size >= 2) return;
    event.preventDefault();
    pointers.current.set(event.pointerId, p);
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function pointerMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    const previous = pointers.current.get(event.pointerId);
    if (!artwork || !previous) return;
    const next = point(event);
    const other = [...pointers.current].find(([id]) => id !== event.pointerId)?.[1];
    pointers.current.set(event.pointerId, next);
    const transform = gestureTransform.current;
    if (other) {
      const before = Math.hypot(previous.x - other.x, previous.y - other.y);
      const after = Math.hypot(next.x - other.x, next.y - other.y);
      if (before > 0) {
        const centerX = template.artwork.x + template.artwork.width / 2;
        const centerY = template.artwork.y + template.artwork.height / 2;
        const anchor = { x: (previous.x + other.x) / 2 - centerX, y: (previous.y + other.y) / 2 - centerY };
        const nextAnchor = { x: (next.x + other.x) / 2 - centerX, y: (next.y + other.y) / 2 - centerY };
        changeTransform(zoomArtworkAt(transform, transform.zoom * after / before, anchor, nextAnchor));
      }
    } else changeTransform({ ...transform, x: transform.x + next.x - previous.x, y: transform.y + next.y - previous.y });
  }
  async function reset() {
    if (dirty && !await confirm({ title: "Reset card?", consequence: "All current artwork and card details will be cleared.", confirmLabel: "Reset" })) return;
    imageGeneration.current++; revision.current++;
    pointers.current.clear(); gestureTransform.current = { ...DEFAULT_TRANSFORM }; setCropGuide(true);
    setArtwork(null); setArtName(""); setDecoding(false); setDesign(defaultDesign()); setEffectEditorRevision(previous => previous + 1); setDirty(false); setOverflow(null); setError("");
  }
  async function exportImage() {
    if (!canExport || !resources) return;
    const currentRevision = revision.current;
    setBusy(true); setError("");
    try {
      const target = document.createElement("canvas");
      const warning = renderCard(target, design, template, artwork, resources.images);
      if (warning) { setOverflow(warning); return; }
      await downloadCard(target, design, format);
      if (revision.current === currentRevision) setDirty(false);
      setExportOpen(false);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not download the card."); }
    finally { setBusy(false); }
  }
  async function leaveCreator() {
    if (dirty && !await confirm({ title: "Discard card?", consequence: "Your current card is not saved. Leave the Card Creator?", confirmLabel: "Leave" })) return;
    setDirty(false);
    const requested = new URLSearchParams(location.search).get("returnTo");
    let destination = "/";
    if (requested?.startsWith("/") && !requested.startsWith("//")) {
      try {
        const url = new URL(requested, location.origin);
        if (url.origin === location.origin && !/^\/card-creator\/?$/.test(url.pathname)) destination = url.pathname + url.search + url.hash;
      } catch { /* An invalid return destination falls back to Home. */ }
    }
    router.replace(destination);
  }
  function selectSection(next: Section) {
    setSection(next);
    if (editingPanel.current) editingPanel.current.scrollTop = 0;
  }
  const exportControls = <div className={styles.exportControls}>
    <div className={styles.labelRow}><span>Format</span><div className={styles.formats}>{(["webp", "png"] as const).map(f => <button type="button" key={f} className="bb-button" aria-pressed={format === f} onClick={() => setFormat(f)}>{f === "webp" ? "WebP" : "PNG"}</button>)}</div></div>
    <div className={styles.labelRow}><small>Resolution</small><span>{template.width} × {template.height}</span></div>
    {error && <p className={styles.warning} role="alert">{error}</p>}
    {overflow && <p className={styles.warning} role="alert">{overflow}</p>}
    {!ready && <p className={styles.warning} role="status">{assetError || "Loading card design…"}</p>}
    <button type="button" className="bb-button bb-button--primary" disabled={!canExport} onClick={() => void exportImage()}><LucideIcon name="download" size={18}/>{busy ? "Preparing…" : "Download " + (format === "webp" ? "WebP" : "PNG")}</button>
    <small className={styles.privacy}>Artwork stays on your device. Designs are not saved.</small>
  </div>;
  const visible = (name: Section) => section === name ? "true" : "false";
  const setZoom = (zoom: number) => changeTransform(zoomArtworkAt(gestureTransform.current, zoom, { x: 0, y: 0 }));
  return <div ref={root} className={styles.creator} data-keyboard={keyboardOpen} data-compact={compact || keyboardOpen}>
    <header className={styles.header}>
      <button className="bb-button bb-button--quiet" type="button" aria-label="Back" onClick={() => void leaveCreator()}><LucideIcon name="arrow-left"/></button>
      <h1>Card Creator</h1>
      <button className={"bb-button bb-button--quiet " + styles.reset} type="button" aria-label="Reset card" title="Reset card" onClick={() => void reset()}><LucideIcon name="refresh-cw" size={18}/><span>Reset</span></button>
      <button className={"bb-button bb-button--primary " + styles.mobileDownload} type="button" aria-label="Download card" title="Download card" onClick={() => setExportOpen(true)}><LucideIcon name="download" size={20}/></button>
    </header>
    <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label="Upload artwork" tabIndex={-1}
      onChange={(event: ChangeEvent<HTMLInputElement>) => { const file = event.target.files?.[0]; event.target.value = ""; void importArtwork(file); }}/>
    <div className={styles.workspace}>
      <div className={styles.editor}>
        <nav className={styles.tabs} aria-label="Card editing sections">
          {sections.map(item => <button data-bb-control="button" key={item} type="button" aria-pressed={section === item} onClick={() => selectSection(item)}><LucideIcon name={sectionIcons[item]} size={18}/><span>{item}</span></button>)}
        </nav>
        <div ref={editingPanel} className={styles.editingPanel}>
        {mobile && error && <p className={styles.warning} role="alert">{error}</p>}
        {mobile && overflow && section !== "Effect" && <p className={styles.warning} role="alert">{overflow}</p>}
        <section className={styles.section} data-visible={visible("Details")} aria-label="Card details">
          <h2>Card details</h2>
          <label className={styles.field}>Card type
            <select className="bb-field" value={design.templateId} onChange={e => {
              const next = templateFor(e.target.value);
              pointers.current.clear(); update({ templateId: next.id, factions: factionsForTemplate(design.factions, next), transform: { ...DEFAULT_TRANSFORM } });
            }}>
              {TEMPLATES.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </label>
          <fieldset className={styles.factions}><legend>Faction <small>({template.maxFactions === 1 ? "Select one" : "Up to two"})</small></legend>
            <div className={styles.factionGrid}>{FACTIONS.map(faction => <button key={faction} className="bb-button" type="button" aria-pressed={design.factions.includes(faction)} onClick={() => selectFaction(faction)} title={faction}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={fingerprintedAsset("/assets/symbols/factions/" + faction.toLowerCase() + ".png")} alt="" width={28} height={28}/><span>{faction}</span>
            </button>)}</div>
            <small>{design.factions.join(" / ")}</small>
          </fieldset>
          <label className={styles.field}>Card name<input className="bb-field" value={design.name} maxLength={100} placeholder="Card name" onChange={e => update({ name: e.target.value })}/></label>
          <div className={styles.stats} data-multiple={Boolean(template.bPower && template.damage)}>
          {template.energy && <NumberField label="Energy cost" value={design.energy} onChange={energy => update({ energy })}/>}
          {template.bPower && <NumberField label="B-Power" value={design.bPower} step={100} modifier onChange={bPower => update({ bPower })}/>}
          {template.damage && <NumberField label="Damage" value={design.damage} modifier onChange={damage => update({ damage })}/>}
          </div>
        </section>
        <section className={styles.section} data-visible={visible("Artwork")} aria-label="Artwork">
          <h2>Artwork</h2>
          <div className={styles.artActions}>
            <button type="button" className="bb-button" onClick={() => input.current?.click()} disabled={decoding}><LucideIcon name="image" size={18}/>{decoding ? "Loading image…" : artwork ? "Replace artwork" : "Choose artwork"}</button>
            {artwork && <button type="button" className="bb-button" aria-label="Remove artwork" title="Remove artwork" onClick={() => { imageGeneration.current++; pointers.current.clear(); setDecoding(false); setArtwork(null); setArtName(""); update({ transform: { ...DEFAULT_TRANSFORM } }); }}><LucideIcon name="trash-2" size={17}/></button>}
          </div>
          {artName && <small className={styles.filename}>{artName}</small>}
          {artwork && <>
            <small className={styles.artworkHint}>{mobile ? "Drag the artwork in the preview · Pinch to zoom" : "Drag the artwork in the preview · Scroll to zoom"}</small>
            <ArtworkControls transform={design.transform} maxX={maxX} maxY={maxY} cropGuide={cropGuide} onGuide={() => setCropGuide(value => !value)}
              onZoom={setZoom} onZoomStep={delta => setZoom((artworkZoomPercent(gestureTransform.current.zoom) + delta) / 100)}
              onNudge={(x, y) => { const transform = gestureTransform.current; changeTransform({ ...transform, x: transform.x + x, y: transform.y + y }); }}
              onFit={() => changeTransform({ ...gestureTransform.current, zoom: DEFAULT_TRANSFORM.zoom })}
              onCenter={() => changeTransform({ ...gestureTransform.current, x: 0, y: 0 })}
              onReset={() => changeTransform({ ...DEFAULT_TRANSFORM })}/>
          </>}
        </section>
        <section className={styles.section} data-visible={visible("Effect")} aria-label="Effect">
          <h2>Effect</h2>
          <Suspense fallback={<div className={styles.effectLoading} role="status">Loading text editor…</div>}>
            <CardEffectEditor key={effectEditorRevision} value={design.effect} align={design.effectAlign} mobile={mobile}
              onChange={effect => update({ effect })} onAlign={effectAlign => update({ effectAlign })}/>
          </Suspense>
          {mobile && overflow && <p className={styles.warning} role="alert">{overflow}</p>}
          <label className={styles.field}>Text size
            <select className="bb-field" value={design.effectSize} onChange={e => update({ effectSize: Number(e.target.value) })}>
              <option value={0}>Automatic</option>{[22, 24, 26, 28, 30, 32, 35, 37, 38].map(size => <option key={size} value={size}>{size}</option>)}
            </select>
          </label>
        </section>
        <section className={styles.section} data-visible={visible("Collection")} aria-label="Collection information">
          <h2>Collection information</h2>
          <label className={styles.field}>Collector number / set<input className="bb-field" value={design.collection} maxLength={44} placeholder="001/100" onChange={e => update({ collection: e.target.value })}/></label>
        </section>
        </div>
      </div>
      <aside className={styles.preview}>
        <div className={styles.stage} data-dragover={dragOver} onDragOver={e => { e.preventDefault(); setDragOver(true); }} onDragLeave={e => { if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setDragOver(false); }} onDrop={e => { e.preventDefault(); setDragOver(false); void importArtwork(e.dataTransfer.files[0]); }}>
          <canvas ref={canvas} width={template.width} height={template.height} aria-label="Live card preview" data-artwork={Boolean(artwork)} data-interactive={artworkMode}
            onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={e => pointers.current.delete(e.pointerId)} onPointerCancel={e => pointers.current.delete(e.pointerId)} onLostPointerCapture={e => pointers.current.delete(e.pointerId)}/>
          {artwork && ready && artworkMode && cropGuide && <svg className={styles.cropGuide} width={template.width} height={template.height}
            viewBox={`0 0 ${template.width} ${template.height}`} aria-hidden="true">
            <rect x={template.artwork.x} y={template.artwork.y} width={template.artwork.width} height={template.artwork.height}
              fill="none" stroke="#171717" strokeWidth={3} vectorEffect="non-scaling-stroke"/>
            <rect x={template.artwork.x} y={template.artwork.y} width={template.artwork.width} height={template.artwork.height}
              fill="none" stroke="#fff" strokeWidth={1.5} strokeDasharray="5 4" vectorEffect="non-scaling-stroke"/>
          </svg>}
          {!artwork && ready && <button className={styles.uploadOverlay} type="button" aria-label="Choose artwork" onClick={() => input.current?.click()}><LucideIcon name="image" size={28}/> Choose artwork</button>}
          {!ready && <div className={styles.loading} role="status">{assetError ? <><span>{assetError}</span><button className="bb-button" onClick={() => { setAssetError(""); setRetry(n => n + 1); }}>Retry</button></> : "Loading card design…"}</div>}
        </div>
        <div className={styles.previewActions}>
          <small>{template.width} × {template.height}</small>
          <div>
            <button type="button" className={"bb-button bb-button--quiet " + styles.compactToggle} aria-label={compact ? "Standard preview" : "Compact preview"} title={compact ? "Standard preview" : "Compact preview"} aria-pressed={compact} onClick={() => setCompact(value => !value)}><LucideIcon name={compact ? "chevron-down" : "chevron-up"} size={18}/></button>
            <button type="button" className="bb-button bb-button--quiet" aria-label="Inspect full-screen preview" title="Inspect full-screen preview" disabled={!ready} onClick={() => setInspectionOpen(true)}><LucideIcon name="maximize" size={18}/></button>
          </div>
        </div>
        <div className={styles.export}>{exportControls}</div>
      </aside>
    </div>
    {inspectionOpen && <InspectionDialog canvasRef={inspectionCanvas} width={template.width} height={template.height} onClose={() => setInspectionOpen(false)}/>}
    {exportOpen && <CreatorDialog title="Download card" onClose={() => setExportOpen(false)}>{exportControls}</CreatorDialog>}
  </div>;
}
