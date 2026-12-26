"use client";
import { blocks, PatchBlockEditor, History, ArticlePreview } from "./PatchBlockEditor";
import { OriginalImage } from "../media/OriginalImage";
import { LoadingStatus } from "../application/LoadingIndicator";
import { useConfirmation } from "../application/ConfirmationProvider";

import { LucideIcon } from "../design-system/LucideIcon";
import { useEffectEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ManagedPatch, PatchChange, PatchElement, PatchSection } from "../../lib/patch-notes-server";
import styles from "./AdminPatchEditor.module.css";
import {articleKey,articleTypeLabel,hotfixParentVersion,nextHotfixVersion,type ArticleType} from "../../lib/patch-notes-presentation";

const TYPES: { value: PatchChange["type"]; label: string }[] = [
  { value: "card", label: "Card" },
  { value: "bakugan", label: "Bakugan" },
  { value: "core", label: "BakuCore" },
  { value: "mechanic", label: "Mechanic" },
  { value: "fix", label: "Bug fix" },
  { value: "general", label: "General" },
];
const newId = () => crypto.randomUUID();
function newChange(type: PatchChange["type"]): PatchChange {
  const images =
    type === "image" || type === "comparison"
      ? Array.from({ length: type === "image" ? 1 : 2 }, () => ({ src: "", caption: "", alt: "" }))
      : undefined;
  return {
    images,
    id: newId(),
    type,
    title: "",
    elementId: "",
    before: "",
    after: "",
    explanation: "",
    classification: type === "fix" ? "fix" : type === "general" ? "new" : "adjustment",
  };
}
const newSection = (): PatchSection => ({ id: newId(), title: "New section", changes: [] });
function newPatch(articleType:ArticleType="patch"): ManagedPatch {
  return {
    format: 1,
    articleType,
    version: "",
    title: "",
    summary: "",
    status: "draft",
    publishedAt: null,
    sections: [articleType==="hotfix"?{...newSection(),title:"Bug Fixes"}:newSection()],
    revision: 0,
    updatedAt: 0,
    updatedBy: "",
  };
}
function validVersion(v: string,type:ArticleType="patch") {
  return type==="hotfix"?!!hotfixParentVersion(v):/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(v);
}
type Listing = { patches: ManagedPatch[]; elements: PatchElement[] };

export function AdminPatchEditor({
  initialVersion,
  onState,onPublicChange,
}: { initialVersion?: string; onState?: (state: { dirty: boolean; busy: boolean }) => void; onPublicChange?: (key:string,removed:boolean)=>void } = {}) {
  const confirmAction = useConfirmation();
  const [listing, setListing] = useState<Listing>({ patches: [], elements: [] });
  const [patch, setPatch] = useState<ManagedPatch | null>(null);
  const [selected, setSelected] = useState("");
  const [view, setView] = useState<"edit" | "preview">("edit");
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  useEffect(() => onState?.({ dirty, busy }), [onState, dirty, busy]);
  const [search, setSearch] = useState("");
  const [elementPicker, setElementPicker] = useState<string | false>(false);
  const edits = useRef(0);
  const saveLock = useRef(false);
  const initialOpened = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/admin/patch-notes", { cache: "no-store" });
      const result = (await response.json()) as Listing & { error?: string; patch: ManagedPatch };
      if (!response.ok) throw new Error(result.error || "Unable to load patch notes.");
      setListing({ patches: result.patches, elements: result.elements });
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load data.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    if (loading || initialOpened.current || !initialVersion) return;
    initialOpened.current = true;
    const item =
      initialVersion === "new" ? newPatch() : listing.patches.find((p) => articleKey(p) === initialVersion);
    if (item) setPatch(structuredClone(item));
  }, [loading, initialVersion, listing.patches]);
  useEffect(() => {
    if (!dirty) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s" && patch) {
        event.preventDefault();
        void save("draft");
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  });

  const update = (fn: (current: ManagedPatch) => ManagedPatch) => {
    edits.current++;
    setPatch((current) => (current ? fn(current) : current));
    setDirty(true);
    setMessage("");
    setError("");
  };
  const editSection = (id: string, fn: (s: PatchSection) => PatchSection) =>
    update((p) => ({ ...p, sections: p.sections.map((s) => (s.id === id ? fn(s) : s)) }));
  const editChange = (sid: string, id: string, fn: (c: PatchChange) => PatchChange) =>
    editSection(sid, (s) => ({ ...s, changes: s.changes.map((c) => (c.id === id ? fn(c) : c)) }));
  const move = <T,>(arr: T[], index: number, dir: number) => {
    const target = index + dir;
    if (target < 0 || target >= arr.length) return arr;
    const next = [...arr];
    [next[index], next[target]] = [next[target], next[index]];
    return next;
  };
  const begin = async (p: ManagedPatch) => {
    if (
      dirty &&
      !(await confirmAction({
        title: "Discard changes",
        consequence: "Unsaved edits will be lost.",
        confirmLabel: "Discard",
      }))
    )
      return;
    const copy = structuredClone(p);
    setPatch(copy);
    setSelected("");
    setDirty(false);
    setError("");
    setMessage("");
    setView("edit");
    setOutlineOpen(false);
  };
  const save = async (mode: "draft" | "published" | "archived", source = patch) => {
    const patch = source;
    if (!patch || saveLock.current) return;
    if (!validVersion(patch.version,patch.articleType)) {
      setError(patch.articleType==="hotfix"?"Enter a four-part Hotfix version (for example, 1.2.0.1).":"Enter a semantic version (for example, 0.4.1).");
      return;
    }
    if (!patch.title.trim()) {
      setError("Give the article a title.");
      return;
    }
    if (
      !patch.revision &&
      patch.status === "draft" &&
      listing.patches.some((p) => articleKey(p) === articleKey(patch))
    ) {
      setError("An article of this type already exists for that version. Open it instead.");
      return;
    }
    const generationBeforePrompt = edits.current;
    if (
      mode === "published" &&
      !(await confirmAction({
        title: "Publish article",
        consequence: `Publish v${patch.version} to all visitors?`,
        confirmLabel: "Publish",
        danger: false,
      }))
    )
      return;
    if (
      mode === "archived" &&
      !(await confirmAction({
        title: "Archive article",
        consequence: `Archive v${patch.version} and remove it from public history?`,
        confirmLabel: "Archive",
      }))
    )
      return;
    if (saveLock.current || generationBeforePrompt !== edits.current) return;
    const generation = edits.current;
    saveLock.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/patch-notes", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ patch: { ...patch, status: mode }, expectedRevision: patch.revision }),
      });
      const result = (await response.json()) as { patch: ManagedPatch; error?: string };
      if (!response.ok) throw new Error(result.error || "Unable to save patch.");
      if (generation === edits.current) {
        setPatch(result.patch);
        setDirty(false);
      } else
        setPatch((current) =>
          current
            ? {
                ...current,
                revision: result.patch.revision,
                status: result.patch.status,
                hasLive: result.patch.hasLive,
              }
            : current,
        );
      if(mode==="published"||mode==="archived")onPublicChange?.(articleKey(result.patch),mode==="archived");
      setMessage(
        mode === "published"
          ? "Published changes saved."
          : mode === "archived"
            ? "Article archived."
            : "Draft saved.",
      );
      setListing((old) => ({
        ...old,
        patches: [result.patch, ...old.patches.filter((p) => articleKey(p) !== articleKey(result.patch))],
      }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed.");
    } finally {
      saveLock.current = false;
      setBusy(false);
    }
  };
  const removeArticle=async()=>{
    if(!patch||saveLock.current||!patch.revision||patch.hasLive||patch.status==="published")return;
    const generation=edits.current;
    // Lock before the confirmation to prevent draft autosave racing deletion.
    saveLock.current=true;setBusy(true);
    try{
      if(!(await confirmAction({title:"Permanently delete article",objectName:articleTypeLabel(patch.articleType)+" · v"+patch.version,consequence:"Delete this article and its revision history permanently? This cannot be undone. Unsaved changes will also be lost.",confirmLabel:"Delete article",danger:true})))return;
      if(generation!==edits.current)return;
      const response=await fetch("/api/admin/patch-notes?id="+encodeURIComponent(articleKey(patch))+"&revision="+patch.revision,{method:"DELETE"});
      const result=await response.json() as {error?:string};
      if(!response.ok)throw new Error(result.error||"Unable to delete article.");
      edits.current++;
      setListing(old=>({...old,patches:old.patches.filter(item=>articleKey(item)!==articleKey(patch))}));
      setPatch(null);setSelected("");setDirty(false);setError("");setMessage("Article permanently deleted.");
      onPublicChange?.(articleKey(patch),true);
    }catch(error){setError(error instanceof Error?error.message:"Unable to delete article.");}
    finally{saveLock.current=false;setBusy(false);}
  };
  async function upload(file: File, sid: string, id: string, index: number) {
    if (saveLock.current) return;
    setError("");
    setMessage("");
    saveLock.current = true;
    setBusy(true);
    try {
      if (file.size > 5 * 1024 * 1024) throw Error("Choose an image up to 5 MB.");
      const bitmap = await createImageBitmap(file);
      bitmap.close();
      const res = await fetch("/api/admin/patch-media", { method: "POST", body: file });
      const result = (await res.json()) as { src: string; error?: string };
      if (!res.ok) throw Error(result.error || "Upload failed.");
      if(sid==="cover")update(p=>({...p,cover:{alt:p.cover?.alt??"",caption:p.cover?.caption??"",src:result.src}}));
      else editChange(sid, id, (c) => ({
        ...c,
        images: c.images?.map((img, i) => (i === index ? { ...img, src: result.src } : img)),
      }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed.");
    } finally {
      saveLock.current = false;
      setBusy(false);
    }
  }
  const autosave = useEffectEvent(() => save("draft"));
  // Saved drafts autosave after the administrator stops typing. Published
  // patches require an explicit save so public content never changes by surprise.
  useEffect(() => {
    if (
      !patch ||
      patch.status !== "draft" ||
      patch.revision === 0 ||
      !dirty ||
      busy ||
      error ||
      !validVersion(patch.version) ||
      !patch.title.trim()
    )
      return;
    const timer = window.setTimeout(() => {
      void autosave();
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [patch, dirty, busy, error]);

  const active = patch?.sections.find((s) => s.id === selected) ?? patch?.sections[0];
  const filtered = useMemo(
    () =>
      listing.patches.filter((p) =>
        `${p.version} ${p.title} ${p.status} ${articleTypeLabel(p.articleType)}`.toLowerCase().includes(query.toLowerCase()),
      ),
    [listing.patches, query],
  );
  const pickerType = patch?.sections.flatMap((s) => s.changes).find((c) => c.id === elementPicker)?.type;
  const catalog = useMemo(
    () =>
      listing.elements
        .filter(
          (e) =>
            (!pickerType || e.kind === pickerType) &&
            `${e.name} ${e.id}`.toLowerCase().includes(search.toLowerCase()),
        )
        .slice(0, 35),
    [listing.elements, search, pickerType],
  );
  const duplicate = (s: PatchSection, c: PatchChange) =>
    editSection(s.id, (x) => ({
      ...x,
      changes: [
        ...x.changes.slice(0, x.changes.findIndex((v) => v.id === c.id) + 1),
        { ...c, id: newId(), title: c.title },
        ...x.changes.slice(x.changes.findIndex((v) => v.id === c.id) + 1),
      ],
    }));
  return (
    <section className={styles.root}>
      {error ? (
        <div className={styles.error} role="alert">
          {error}
        </div>
      ) : null}
      {message ? (
        <div className={styles.success} role="status">
          {message}
        </div>
      ) : null}
      {!patch ? (
        <>
          <div className={styles.toolbar}>
            <div>
              <span className={styles.eyebrow}>CONTENT MANAGEMENT</span>
              <h2>Website Updates</h2>
              <p>Create and publish Release Notes, Patch Notes and Hotfixes.</p>
            </div>
            <div className={styles.creationActions}>
              <button className={styles.primary} onClick={()=>begin(newPatch("release"))}>+ Release Notes</button>
              <button onClick={()=>begin(newPatch("patch"))}>+ Patch Notes</button>
              <button onClick={()=>begin(newPatch("hotfix"))}>+ Hotfix</button>
            </div>
          </div>
          <label className={styles.searchLabel}>
            Search articles
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search versions, titles, status…"
            />
          </label>
          {loading ? <LoadingStatus label="Loading articles…" /> : null}
          <div className={styles.patchList}>
            {filtered.map((p) => (
              <button key={articleKey(p)} className={styles.patchRow} onClick={() => begin(p)}>
                <strong>v{p.version}</strong>
                <span>{p.title}</span>
                <small>{articleTypeLabel(p.articleType)} · {p.status}</small>
                <LucideIcon name="chevron-right" size={16} />
              </button>
            ))}
            {!loading && !filtered.length ? (
              <p>No saved articles found. Create a new draft to get started.</p>
            ) : null}
          </div>
        </>
      ) : (
        <>
          <div className={styles.toolbar}>
            <div className={styles.toolbarLeft}>
              <button
                disabled={busy}
                onClick={async () => {
                  if (
                    dirty &&
                    !(await confirmAction({
                      title: "Discard changes",
                      consequence: "Unsaved edits will be lost.",
                      confirmLabel: "Discard",
                    }))
                  )
                    return;
                  setPatch(null);
                  setError("");
                  setMessage("");
                  setDirty(false);
                  void load();
                }}
              >
                <LucideIcon name="arrow-left" size={16} /> Articles
              </button>
              <div>
                <strong>{patch.version ? `v${patch.version}` : "New article"}</strong>
                <small>
                  {dirty
                    ? "Unsaved changes"
                    : patch.status === "published"
                      ? "Published"
                      : patch.status === "archived"
                        ? "Archived"
                        : patch.hasLive
                          ? "Draft · previous version live"
                          : "Draft"}
                </small>
              </div>
            </div>
            <div className={styles.toolbarActions}>
              <button onClick={() => setOutlineOpen((v) => !v)} className={styles.outlineToggle}>
                Outline
              </button>
              <button onClick={() => setView((v) => (v === "edit" ? "preview" : "edit"))}>
                {view === "edit" ? "Preview" : "Edit"}
              </button>
              <button onClick={() => void save("draft")} disabled={busy || (!dirty && patch.revision > 0)}>
                {"Save Draft"}
              </button>
              <button className={styles.primary} onClick={() => void save("published")} disabled={busy}>
                Publish
              </button>
            </div>
          </div>
          <div className={styles.editorLayout} aria-busy={busy}>
            <aside className={`${styles.outline} ${outlineOpen ? styles.outlineVisible : ""}`}>
              <strong className={styles.eyebrow}>ARTICLE OUTLINE</strong>
              <button
                className={selected === "" ? styles.selected : ""}
                onClick={() => {
                  setView("edit");
                  setSelected("");
                  setOutlineOpen(false);
                }}
              >
                Overview
              </button>
              {patch.sections.map((s, i) => (
                <div className={styles.outlineEntry} key={s.id}>
                  <button
                    className={selected === s.id ? styles.selected : ""}
                    onClick={() => {
                      setView("edit");
                      setSelected(s.id);
                      setOutlineOpen(false);
                    }}
                  >
                    {s.title} <small>{s.changes.length}</small>
                  </button>
                  <div className={styles.miniActions}>
                    <button
                      title="Move section up"
                      aria-label={`Move ${s.title} up`}
                      disabled={!i}
                      onClick={() => update((p) => ({ ...p, sections: move(p.sections, i, -1) }))}
                    >
                      <LucideIcon name="arrow-up" size={16} />
                    </button>
                    <button
                      title="Move section down"
                      aria-label={`Move ${s.title} down`}
                      disabled={i === patch.sections.length - 1}
                      onClick={() => update((p) => ({ ...p, sections: move(p.sections, i, 1) }))}
                    >
                      <LucideIcon name="arrow-down" size={16} />
                    </button>
                  </div>
                </div>
              ))}
              <button
                disabled={patch.sections.length >= 30}
                className={styles.addLink}
                onClick={() => {
                  const s = newSection();
                  update((p) => ({ ...p, sections: [...p.sections, s] }));
                  setView("edit");
                  setSelected(s.id);
                  setOutlineOpen(false);
                }}
              >
                + Add section · {patch.sections.length}/30
              </button>
              {patch.status !== "archived" && (patch.revision > 0 || patch.status === "published") ? (
                <button className={styles.archive} disabled={busy} onClick={() => void save("archived")}>
                  Archive article
                </button>
              ) : null}
            </aside>
            <div className={styles.canvas}>
              {view === "preview" ? (
                <ArticlePreview patch={patch} />
              ) : selected === "" ? (
                <div className={styles.form}>
                  <h2>Article Details</h2>
                  <label>Article type<select value={patch.articleType??"patch"} disabled={busy||patch.revision>0||patch.status==="published"} onChange={event=>update(p=>{const articleType=event.target.value as ArticleType;return {...p,articleType,version:"",parentVersion:undefined,sections:articleType==="hotfix"?[{...newSection(),title:"Bug Fixes"}]:p.sections};})}><option value="patch">Patch Notes</option><option value="release">Release Notes</option><option value="hotfix">Hotfix</option></select></label>
                  {patch.articleType==="hotfix"&&<label>Parent Patch *<select value={patch.parentVersion??""} disabled={busy||patch.revision>0} onChange={event=>update(p=>({...p,parentVersion:event.target.value,version:event.target.value?nextHotfixVersion(event.target.value,listing.patches):""}))}><option value="">Select parent Patch…</option>{listing.patches.filter(item=>(item.articleType??"patch")==="patch").map(item=><option key={item.version} value={item.version}>v{item.version} — {item.title}{item.status==="published"?"":" (not published)"}</option>)}</select><small>The next available number is suggested. The parent must be published before its Hotfix.</small></label>}
                  <label>
                    Version{" "}
                    <input
                      placeholder={patch.articleType==="hotfix"?"1.2.0.1":"0.4.1"}
                      value={patch.version}
                      maxLength={40}
                      disabled={busy || patch.revision > 0 || patch.status === "published"}
                      onChange={(e) => update((p) => ({ ...p, version: e.target.value }))}
                    />
                  </label>
                  <label>
                    Publication date
                    <input
                      type="date"
                      value={patch.publishedAt?.slice(0, 10) ?? ""}
                      onChange={(e) => update((p) => ({ ...p, publishedAt: e.target.value || null }))}
                    />
                    <small>Blank uses the day you publish. This date does not schedule publication.</small>
                  </label>
                  <label>
                    Title{" "}
                    <input
                      maxLength={160}
                      value={patch.title}
                      onChange={(e) => update((p) => ({ ...p, title: e.target.value }))}
                      placeholder="Article title"
                    />
                  </label>
                  <label>
                    Summary{" "}
                    <textarea
                      maxLength={1000}
                      value={patch.summary}
                      rows={3}
                      onChange={(e) => update((p) => ({ ...p, summary: e.target.value }))}
                      placeholder="What should players know about this update?"
                    />
                  </label>
                  <div className={styles.media}>
                    <strong>More articles carousel</strong>
                    <label>Selection mode<select disabled={busy} value={patch.relatedArticles ? "manual" : "latest"} onChange={event=>update(p=>({...p,relatedArticles:event.target.value==="manual"?[]:undefined}))}><option value="latest">Latest five articles</option><option value="manual">Hand-picked articles</option></select></label>
                    {patch.relatedArticles && Array.from({length:5},(_,index)=><label key={index}>Article {index+1}<select disabled={busy} value={patch.relatedArticles?.[index]??""} onChange={event=>{const key=event.target.value;update(p=>{const keys=[...(p.relatedArticles??[])];if(key)keys[index]=key;else keys.splice(index,1);return {...p,relatedArticles:keys.filter(Boolean)};});}}><option value="">Automatic selection</option>{listing.patches.filter(item=>(item.status==="published"||item.hasLive)&&articleKey(item)!==articleKey(patch)&&(!patch.relatedArticles?.includes(articleKey(item))||patch.relatedArticles[index]===articleKey(item))).map(item=><option key={articleKey(item)} value={articleKey(item)}>{articleTypeLabel(item.articleType)} · v{item.version} — {item.title}</option>)}</select></label>)}
                    <small>Only published articles appear publicly. Empty or unavailable selections are filled with the latest articles.</small>
                  </div>
                  <div className={styles.media}>
                    <strong>Cover artwork (optional)</strong>
                    {patch.cover?.src&&<><OriginalImage src={patch.cover.src} alt={patch.cover.alt}/><button type="button" disabled={busy} onClick={()=>update(p=>({...p,cover:undefined}))}>Remove cover</button>
                    <label>Alternative text (required)<input maxLength={250} value={patch.cover.alt} onChange={event=>update(p=>({...p,cover:{...p.cover!,alt:event.target.value}}))}/></label>
                    <label>Caption<input maxLength={250} value={patch.cover.caption} onChange={event=>update(p=>({...p,cover:{...p.cover!,caption:event.target.value}}))}/></label></>}
                    <label>{patch.cover?.src?"Replace":"Upload"} cover · PNG, JPEG or WebP up to 5 MB<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={event=>{const file=event.target.files?.[0];event.target.value="";if(file)void upload(file,"cover","",0);}}/></label>
                  </div>
                  <p className={styles.hint}>
                    Article type and version cannot be changed after the first save, so existing links remain stable.
                    Publishing does not change the deployed software version.
                  </p>
                  {patch.revision > 0 && (
                    <History
                      key={patch.revision}
                      patch={patch}
                      restore={async (old) => {
                        if (
                          busy ||
                          !(await confirmAction({
                            title: "Restore revision",
                            consequence:
                              "Replace current edits with this revision as a draft? The live article will stay unchanged.",
                            confirmLabel: "Restore",
                            danger: false,
                          }))
                        )
                          return;
                        await save("draft", {
                          ...patch,
                          title: old.title,
                          summary: old.summary,
                          sections: old.sections,
                          cover: old.cover,
                          relatedArticles: old.relatedArticles,
                          publishedAt: old.publishedAt,
                          status: "draft",
                        });
                      }}
                    />
                  )}
                  {patch.revision>0&&!patch.hasLive&&patch.status!=="published"&&<button type="button" className={styles.danger} disabled={busy} onClick={()=>void removeArticle()}>Delete article permanently</button>}
                  <button
                    onClick={() => setSelected(patch.sections[0]?.id || "")}
                    disabled={!patch.sections.length}
                  >
                    Edit sections <LucideIcon name="arrow-right" size={16} />
                  </button>
                </div>
              ) : active ? (
                <div className={styles.form}>
                  <div className={styles.sectionHead}>
                    <label>
                      Section title{" "}
                      <input
                        maxLength={120}
                        value={active.title}
                        onChange={(e) => editSection(active.id, (s) => ({ ...s, title: e.target.value }))}
                      />
                    </label>
                    <button
                      className={styles.danger}
                      onClick={async () => {
                        if (
                          !(await confirmAction({
                            title: "Remove section",
                            consequence: "Remove this section and all its entries?",
                            confirmLabel: "Remove Section",
                          }))
                        )
                          return;
                        update((p) => ({ ...p, sections: p.sections.filter((s) => s.id !== active.id) }));
                        setSelected("");
                      }}
                    >
                      Remove section
                    </button>
                  </div>
                  {active.changes.map((c, i) => (
                    <article className={styles.changeEditor} key={c.id}>
                      <div className={styles.changeHeader}>
                        <strong>
                          {i + 1} · {[...blocks, ...TYPES].find((t) => t.value === c.type)?.label}
                        </strong>
                        <div className={styles.miniActions}>
                          <button
                            title="Move up"
                            disabled={!i}
                            onClick={() =>
                              editSection(active.id, (s) => ({ ...s, changes: move(s.changes, i, -1) }))
                            }
                          >
                            <LucideIcon name="arrow-up" size={16} />
                          </button>
                          <button
                            title="Move down"
                            disabled={i === active.changes.length - 1}
                            onClick={() =>
                              editSection(active.id, (s) => ({ ...s, changes: move(s.changes, i, 1) }))
                            }
                          >
                            <LucideIcon name="arrow-down" size={16} />
                          </button>
                          <button
                            title="Duplicate"
                            disabled={active.changes.length >= 100}
                            onClick={() => duplicate(active, c)}
                          >
                            Duplicate
                          </button>
                          <button
                            title="Delete"
                            onClick={async () => {
                              if (
                                await confirmAction({
                                  title: "Delete change",
                                  consequence: "Delete this change?",
                                  confirmLabel: "Delete",
                                })
                              )
                                editSection(active.id, (s) => ({
                                  ...s,
                                  changes: s.changes.filter((x) => x.id !== c.id),
                                }));
                            }}
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                      {blocks.some((b) => b.value === c.type) ? (
                        <PatchBlockEditor
                          block={c}
                          edit={(fields) => editChange(active.id, c.id, (v) => ({ ...v, ...fields }))}
                          upload={(file, index) => void upload(file, active.id, c.id, index)}
                        />
                      ) : (
                        <>
                          <div className={styles.two}>
                            <label>
                              Type{" "}
                              <select
                                value={c.type}
                                onChange={(e) =>
                                  editChange(active.id, c.id, (v) => ({
                                    ...v,
                                    elementId: "",
                                    type: e.target.value as PatchChange["type"],
                                  }))
                                }
                              >
                                {TYPES.map((t) => (
                                  <option value={t.value} key={t.value}>
                                    {t.label}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label>
                              Classification{" "}
                              <select
                                value={c.classification}
                                onChange={(e) =>
                                  editChange(active.id, c.id, (v) => ({
                                    ...v,
                                    classification: e.target.value as PatchChange["classification"],
                                  }))
                                }
                              >
                                {["adjustment", "buff", "nerf", "fix", "new"].map((v) => (
                                  <option key={v}>{v}</option>
                                ))}
                              </select>
                            </label>
                          </div>
                          <label>
                            Change title{" "}
                            <input
                              maxLength={160}
                              value={c.title}
                              onChange={(e) =>
                                editChange(active.id, c.id, (v) => ({ ...v, title: e.target.value }))
                              }
                              placeholder="Describe the change briefly"
                            />
                          </label>
                          {["card", "bakugan", "core"].includes(c.type) ? (
                            <div className={styles.elementSelect}>
                              <label>
                                Catalogue element{" "}
                                <input
                                  readOnly
                                  value={
                                    listing.elements.find((e) => e.id === c.elementId)?.name || c.elementId
                                  }
                                  placeholder="Select an element…"
                                  onClick={() => {
                                    setElementPicker(c.id);
                                    setSearch("");
                                  }}
                                />
                              </label>
                              <button
                                onClick={() => {
                                  setElementPicker(c.id);
                                  setSearch("");
                                }}
                              >
                                Find
                              </button>
                              {c.elementId ? (
                                <button
                                  onClick={() =>
                                    editChange(active.id, c.id, (v) => ({ ...v, elementId: "" }))
                                  }
                                >
                                  Clear
                                </button>
                              ) : null}
                            </div>
                          ) : null}
                          <div className={styles.two}>
                            <label>
                              Before{" "}
                              <textarea
                                maxLength={4000}
                                rows={3}
                                value={c.before}
                                onChange={(e) =>
                                  editChange(active.id, c.id, (v) => ({ ...v, before: e.target.value }))
                                }
                                placeholder="Previous stat, effect or behaviour"
                              />
                            </label>
                            <label>
                              After{" "}
                              <textarea
                                maxLength={4000}
                                rows={3}
                                value={c.after}
                                onChange={(e) =>
                                  editChange(active.id, c.id, (v) => ({ ...v, after: e.target.value }))
                                }
                                placeholder="New stat, effect or behaviour"
                              />
                            </label>
                          </div>
                          <label>
                            Explanation{" "}
                            <textarea
                              maxLength={8000}
                              rows={4}
                              value={c.explanation}
                              onChange={(e) =>
                                editChange(active.id, c.id, (v) => ({ ...v, explanation: e.target.value }))
                              }
                              placeholder="Impact, reasoning, edge cases or examples…"
                            />
                          </label>
                        </>
                      )}
                    </article>
                  ))}
                  <div className={styles.quickAdd}>
                    <span>Add block · {active.changes.length}/100</span>
                    {[...blocks, ...TYPES].map((t) => (
                      <button
                        disabled={active.changes.length >= 100}
                        key={t.value}
                        onClick={() =>
                          editSection(active.id, (s) => ({
                            ...s,
                            changes: [...s.changes, newChange(t.value)],
                          }))
                        }
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <p>Select a section from the outline.</p>
              )}
            </div>
          </div>
          <div className={styles.mobileActions}>
            <button onClick={() => void save("draft")} disabled={busy || (!dirty && patch.revision > 0)}>
              Save Draft
            </button>
            <button className={styles.primary} onClick={() => void save("published")} disabled={busy}>
              Publish
            </button>
          </div>
          {elementPicker ? (
            <div
              className={styles.modalBackdrop}
              role="presentation"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) setElementPicker(false);
              }}
            >
              <div
                className={styles.modal}
                role="dialog"
                aria-modal="true"
                aria-label="Select a catalogue element"
              >
                <div className={styles.modalHeader}>
                  <strong>Select game element</strong>
                  <button onClick={() => setElementPicker(false)}>Close</button>
                </div>
                <input
                  autoFocus
                  placeholder="Search by name or catalogue ID…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <div className={styles.catalogResults}>
                  {catalog.map((e) => (
                    <button
                      key={e.id}
                      onClick={() => {
                        editChange(active!.id, elementPicker, (v) => ({
                          ...v,
                          elementId: e.id,
                          title: v.title || e.name,
                        }));
                        setElementPicker(false);
                      }}
                    >
                      {e.art ? <OriginalImage src={e.art} alt="" loading="lazy" /> : null}
                      <span>
                        <strong>{e.name}</strong>
                        <small>{e.id}</small>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
