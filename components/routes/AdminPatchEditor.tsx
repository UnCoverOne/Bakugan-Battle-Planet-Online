"use client";
import { History, ArticlePreview } from "./PatchBlockEditor";
import { modernBlocks, PatchModernBlock } from "./PatchModernBlock";
import { PatchRichEditor } from "./PatchRichEditor";
import {richPlainText} from "../../lib/patch-rich-text";
import { makeArticleBlock, upgradeArticle, emptyImage, acknowledgeDraftSave } from "../../lib/patch-editor-model";
import { AdminModal } from "./AdminModal";
import { OriginalImage } from "../media/OriginalImage";
import { LoadingStatus } from "../application/LoadingIndicator";
import { useConfirmation } from "../application/ConfirmationProvider";

import { LucideIcon } from "../design-system/LucideIcon";
import { useEffectEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ManagedPatch, PatchChange, PatchElement, PatchSection } from "../../lib/patch-notes-server";
import styles from "./AdminPatchEditor.module.css";
import {articleKey,articleVersionKey,articleTypeLabel,hotfixParentVersion,nextHotfixVersion,type ArticleType} from "../../lib/patch-notes-presentation";

const newId = () => crypto.randomUUID();
const newSection = (): PatchSection => ({ id: newId(), title: "New section", changes: [] });
function newPatch(articleType:ArticleType="patch"): ManagedPatch {
  return {
    format: 2,
    summaryRich: [],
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
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [draftError, setDraftError] = useState("");
  const writeBusy = busy || savingDraft;
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  useEffect(() => onState?.({ dirty, busy: writeBusy }), [onState, dirty, writeBusy]);
  const [sectionQuery,setSectionQuery]=useState("");
  const [organizer,setOrganizer]=useState(false);
  const [sectionSelection,setSectionSelection]=useState<string[]>([]);
  const [actions,setActions]=useState(false);
  const [settings,setSettings]=useState(false);
  const [historyOpen,setHistoryOpen]=useState(false);
  const [dragSection,setDragSection]=useState<string|null>(null);
  const [dragBlock,setDragBlock]=useState<string|null>(null);
  const edits = useRef(0);
  const saveLock = useRef(false);
  const draftInFlight = useRef<Promise<void> | null>(null);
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
    if (item) setPatch(upgradeArticle(structuredClone(item)));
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
    setDraftError("");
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
    if (saveLock.current) return;
    if (
      dirty &&
      !(await confirmAction({
        title: "Discard changes",
        consequence: "Unsaved edits will be lost.",
        confirmLabel: "Discard",
      }))
    )
      return;
    if (saveLock.current) return;
    const copy = upgradeArticle(structuredClone(p));
    setDraftError("");
    setPatch(copy);
    setSelected("");
    setDirty(false);
    setError("");
    setMessage("");
    setView("edit");
    setSectionQuery("");setActions(false);setSettings(false);setHistoryOpen(false);
  };
  const save = async (mode: "draft" | "published" | "archived", source = patch, background = mode === "draft" && source === patch) => {
    const patch = source;
    const reportSaveError = background ? setDraftError : setError;
    if (!patch || saveLock.current) return;
    if (!validVersion(patch.version,patch.articleType)) {
      reportSaveError(patch.articleType==="hotfix"?"Enter a four-part Hotfix version (for example, 1.2.0.1).":"Enter a semantic version (for example, 0.4.1).");
      return;
    }
    if (!patch.title.trim()) {
      reportSaveError("Give the article a title.");
      return;
    }
    if (
      listing.patches.some((p) => articleKey(p) !== patch.articleId && articleVersionKey(p) === articleVersionKey(patch))
    ) {
      reportSaveError("An article of this type already exists for that version. Open it instead.");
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
    // Draft writes serialize with publication, navigation and uploads, but never
    // disable the editor or replace its active contenteditable DOM.
    let finishDraft = () => {};
    if (background) {
      draftInFlight.current = new Promise<void>(resolve => { finishDraft = resolve; });
      setSavingDraft(true);
    } else setBusy(true);
    setDraftError("");
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/admin/patch-notes", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ patch: { ...patch, status: mode }, expectedRevision: patch.revision }),
      });
      const result = (await response.json()) as { patch: ManagedPatch; error?: string };
      if (!response.ok) throw new Error(result.error || "Unable to save patch.");
      if (background || generation !== edits.current) {
        setPatch(current => current ? acknowledgeDraftSave(current, result.patch) : current);
      } else {
        setPatch(upgradeArticle(result.patch));
      }
      if (generation === edits.current) setDirty(false);
      if(mode==="published"||mode==="archived")onPublicChange?.(articleKey(result.patch),mode==="archived");
      if (!background) setMessage(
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
      reportSaveError(e instanceof Error ? e.message : "Save failed.");
    } finally {
      saveLock.current = false;
      if (background) {
        draftInFlight.current = null;
        finishDraft();
        setSavingDraft(false);
      } else setBusy(false);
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
  async function upload(files: File[], sid: string, id: string, index: number, comparison?:number) {
    if (!files.length) return;
    // A file selected while a background write is in flight must not be dropped.
    if (draftInFlight.current) await draftInFlight.current;
    if(saveLock.current)return;
    setError("");setMessage("");saveLock.current=true;setBusy(true);
    try{
      for(const [offset,file] of files.entries()){
        if(!["image/png","image/jpeg","image/webp"].includes(file.type)||file.size>5*1024*1024)throw Error("Choose PNG, JPEG or WebP images up to 5 MB.");
        const bitmap=await createImageBitmap(file);bitmap.close();
        const res=await fetch("/api/admin/patch-media",{method:"POST",body:file});
        const result=await res.json() as {src:string;error?:string};
        if(!res.ok)throw Error(result.error||"Upload failed.");
        if(sid==="cover")update(p=>({...p,cover:{alt:p.cover?.alt??"",caption:p.cover?.caption??"",src:result.src}}));
        else editChange(sid,id,c=>{
          const at=index+offset;
          if(comparison!==undefined)return {...c,comparisons:c.comparisons?.map((v,i)=>i===comparison?{...v,images:[0,1].map(j=>j===at?{...(v.images?.[j]??emptyImage()),src:result.src}:v.images?.[j]??emptyImage())}:v)};
          const images=[...(c.images??[])];if(at>=images.length)images.push({...emptyImage(),src:result.src});else images[at]={...images[at],src:result.src};
          return {...c,images};
        });
      }
    }catch(e){setError(e instanceof Error?e.message:"Upload failed.");}
    finally{saveLock.current=false;setBusy(false);}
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
      writeBusy ||
      historyOpen ||
      draftError ||
      error ||
      !validVersion(patch.version,patch.articleType) ||
      !patch.title.trim()
    )
      return;
    const timer = window.setTimeout(() => {
      void autosave();
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [patch, dirty, writeBusy, historyOpen, draftError, error]);

  useEffect(()=>{if(selected)document.getElementById("patch-outline-"+selected)?.scrollIntoView({block:"nearest"});},[selected]);
  const active = patch?.sections.find((s) => s.id === selected) ?? patch?.sections[0];
  const filtered = useMemo(
    () =>
      listing.patches.filter((p) =>
        `${p.version} ${p.title} ${p.status} ${articleTypeLabel(p.articleType)}`.toLowerCase().includes(query.toLowerCase()),
      ),
    [listing.patches, query],
  );
  const selectSection=(id:string)=>{setView("edit");setSelected(id);};
  const addSection=()=>{const s=newSection();update(p=>({...p,sections:[...p.sections,s]}));selectSection(s.id);};
  const sectionMove=(from:string,to:string)=>update(p=>{const sections=[...p.sections],i=sections.findIndex(s=>s.id===from),j=sections.findIndex(s=>s.id===to);if(i<0||j<0||i===j)return p;sections.splice(j,0,...sections.splice(i,1));return {...p,sections};});
  const removeSection=async(id:string)=>{if(await confirmAction({title:"Remove section",consequence:"Remove this section and all its content?",confirmLabel:"Remove section"})){update(p=>({...p,sections:p.sections.filter(s=>s.id!==id)}));if(selected===id)setSelected("");}};
  const cloneSection=(id:string)=>{const s=patch?.sections.find(s=>s.id===id);if(!s)return;const copy={...structuredClone(s),id:newId(),title:s.title+" (copy)",changes:s.changes.map(c=>({...structuredClone(c),id:newId()}))};update(p=>{const sections=[...p.sections];sections.splice(sections.findIndex(s=>s.id===id)+1,0,copy);return {...p,sections};});selectSection(copy.id);};
  const insertBlock=(sid:string,index:number,type:PatchChange["type"])=>editSection(sid,s=>{const changes=[...s.changes];changes.splice(index,0,makeArticleBlock(type));return {...s,changes};});
  const addMenu=(sid:string,index:number,disabled:boolean)=><select data-bb-control="field" className={styles.addBlock} aria-label="Insert block" disabled={disabled||busy} value="" onChange={e=>{if(e.target.value)insertBlock(sid,index,e.target.value as PatchChange["type"]);}}><option value="">+ Add block</option>{modernBlocks.map(b=><option key={b.value} value={b.value}>{b.label}</option>)}</select>;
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
              <button className={"bb-button bb-button--primary "+styles.primary} onClick={()=>begin(newPatch("release"))}>+ Release Notes</button>
              <button data-bb-control="button" onClick={()=>begin(newPatch("patch"))}>+ Patch Notes</button>
              <button data-bb-control="button" onClick={()=>begin(newPatch("hotfix"))}>+ Hotfix</button>
            </div>
          </div>
          <label className={styles.searchLabel}>
            Search articles
            <input data-bb-control="field"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search versions, titles, status…"
            />
          </label>
          {loading ? <LoadingStatus label="Loading articles…" /> : null}
          <div className={styles.patchList}>
            {filtered.map((p) => (
              <button data-bb-control="button" key={articleKey(p)} className={styles.patchRow} onClick={() => begin(p)}>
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
              <button data-bb-control="button"
                disabled={writeBusy}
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
                  if (saveLock.current) return;
                  setPatch(null);
                  setDraftError("");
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
                <small className={styles.saveStatus} role="status" aria-live="polite"
                  data-save-state={savingDraft?"saving":draftError?"failed":dirty?"dirty":"saved"}
                  title={draftError ? draftError+" Use Save Draft to retry." : patch.status==="draft"&&patch.hasLive?"Previous version remains live":undefined}>
                  {savingDraft ? "Saving…" : draftError ? "Save failed · retry" : dirty ? "Unsaved changes"
                    : patch.status === "published" ? "Published"
                    : patch.status === "archived" ? "Archived"
                    : patch.revision > 0 ? "Draft saved" : "New draft"}
                  {draftError && <span className="sr-only">. {draftError}. Use Save Draft to retry.</span>}
                </small>
              </div>
            </div>
            <div className={styles.toolbarActions}>
              <button data-bb-control="button" type="button" onClick={()=>setActions(v=>!v)} aria-expanded={actions} title="Article actions"><LucideIcon name="ellipsis" size={18}/></button>
              {actions&&<div className={styles.articleActions}><button data-bb-control="button" onClick={()=>{setActions(false);setSettings(true);}}>Article settings</button>{patch.revision>0&&<button data-bb-control="button" disabled={writeBusy} onClick={()=>{setActions(false);setHistoryOpen(true);}}>Revision history</button>}{patch.status!=="archived"&&(patch.revision>0||patch.status==="published")&&<button data-bb-control="button" disabled={writeBusy} onClick={()=>{setActions(false);void save("archived");}}>Archive article</button>}{patch.revision>0&&!patch.hasLive&&patch.status!=="published"&&<button data-bb-control="button" disabled={writeBusy} onClick={()=>{setActions(false);void removeArticle();}}>Delete article</button>}</div>}
              <button data-bb-control="button" onClick={() => setView((v) => (v === "edit" ? "preview" : "edit"))}>
                {view === "edit" ? "Preview" : "Edit"}
              </button>
              <button className="bb-button bb-button--blue" onClick={() => void save("draft")} disabled={writeBusy || (!dirty && patch.revision > 0 && !draftError)}>
                {"Save Draft"}
              </button>
              <button className={"bb-button bb-button--primary "+styles.primary} onClick={() => void save("published")} disabled={writeBusy}>
                Publish
              </button>
            </div>
          </div>
          <div className={styles.sectionNavigator}>
            <button data-bb-control="button" type="button" disabled={!selected} onClick={()=>{const i=patch.sections.findIndex(s=>s.id===selected);selectSection(patch.sections[i-1]?.id??"");}}>‹</button>
            <select data-bb-control="field" aria-label="Navigate to section" value={selected} onChange={e=>selectSection(e.target.value)}><option value="">Article overview</option>{patch.sections.map(s=><option key={s.id} value={s.id}>{s.title}</option>)}</select>
            <button data-bb-control="button" type="button" disabled={selected===patch.sections.at(-1)?.id||!patch.sections.length} onClick={()=>{const i=patch.sections.findIndex(s=>s.id===selected);selectSection(patch.sections[i+1]?.id??"");}}>›</button>
            <button data-bb-control="button" type="button" onClick={()=>setOrganizer(true)}>Organize</button>
          </div>
          <div className={styles.editorLayout} aria-busy={busy}>
            <aside className={styles.outline}>
              <div className={styles.outlineTop}><strong>Sections</strong><button data-bb-control="button" type="button" onClick={()=>setOrganizer(true)} title="Organize sections">Organize</button></div>
              <input data-bb-control="field" aria-label="Find section" placeholder="Find section…" value={sectionQuery} onChange={e=>setSectionQuery(e.target.value)}/>
              <button data-bb-control="button" className={!selected?styles.selected:""} onClick={()=>selectSection("")}>Article overview</button>
              <div className={styles.outlineList}>
                {patch.sections.filter(s=>s.title.toLowerCase().includes(sectionQuery.toLowerCase())).map(s=><div key={s.id} id={"patch-outline-"+s.id} className={styles.outlineEntry} draggable={!busy} onDragStart={e=>{setDragSection(s.id);e.dataTransfer.setData("text/plain",s.id);}} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(dragSection)sectionMove(dragSection,s.id);setDragSection(null);}} onDragEnd={()=>setDragSection(null)}><span aria-hidden="true">⋮⋮</span><button data-bb-control="button" title={s.title} className={selected===s.id?styles.selected:""} onClick={()=>selectSection(s.id)}>{s.title}</button></div>)}
              </div>
              <button data-bb-control="button" className={styles.addLink} disabled={patch.sections.length>=30||busy} onClick={addSection}>+ Add section</button>
            </aside>
            <div className={styles.canvas}>
              {view === "preview" ? (
                <ArticlePreview patch={patch} />
              ) : selected === "" ? (
                <div className={styles.overviewForm}>
                  <div className={styles.detailsFields}>
                  <h2>Article details</h2>
                  <label>Article type<select data-bb-control="field" value={patch.articleType??"patch"} disabled={busy} onChange={event=>update(p=>{const articleType=event.target.value as ArticleType;return {...p,articleType,version:articleType==="hotfix"?"":p.articleType==="hotfix"?p.parentVersion??"":p.version,parentVersion:undefined,sections:articleType==="hotfix"&&p.sections.length===1&&!p.sections[0].changes.length?[{...p.sections[0],title:"Bug Fixes"}]:p.sections};})}><option value="patch">Patch Notes</option><option value="release">Release Notes</option><option value="hotfix">Hotfix</option></select></label>
                  {patch.articleType==="hotfix"&&<label>Parent Patch *<select data-bb-control="field" value={patch.parentVersion??""} disabled={busy} onChange={event=>update(p=>({...p,parentVersion:event.target.value,version:event.target.value?(p.parentVersion===event.target.value?p.version:nextHotfixVersion(event.target.value,listing.patches.filter(item=>articleKey(item)!==p.articleId))):""}))}><option value="">Select parent Patch…</option>{listing.patches.filter(item=>(item.articleType??"patch")==="patch"&&articleKey(item)!==patch.articleId).map(item=><option key={item.version} value={item.version}>v{item.version} — {item.title}{item.status==="published"?"":" (not published)"}</option>)}</select><small>The next available number is suggested. The parent must be published before its Hotfix.</small></label>}
                  <label>
                    Version{" "}
                    <input data-bb-control="field"
                      placeholder={patch.articleType==="hotfix"?"1.2.0.1":"0.4.1"}
                      value={patch.version}
                      maxLength={40}
                      disabled={busy}
                      onChange={(e) => update((p) => ({ ...p, version: e.target.value }))}
                    />
                  </label>
                  <label>
                    Publication date
                    <input data-bb-control="field"
                      type="date"
                      value={patch.publishedAt?.slice(0, 10) ?? ""}
                      onChange={(e) => update((p) => ({ ...p, publishedAt: e.target.value || null }))}
                    />
                    <small>Blank uses the day you publish. This date does not schedule publication.</small>
                  </label>
                  <label>
                    Title{" "}
                    <input data-bb-control="field"
                      maxLength={160}
                      value={patch.title}
                      onChange={(e) => update((p) => ({ ...p, title: e.target.value }))}
                      placeholder="Article title"
                    />
                  </label>
                  </div>
                  <div className={styles.media}>
                    <strong>Cover artwork (optional)</strong>{patch.cover?.src&&<><label>Banner presentation<select data-bb-control="field" value={patch.bannerMode??"separate"} onChange={e=>update(p=>({...p,bannerMode:e.target.value as ManagedPatch["bannerMode"]}))}><option value="overlay">Title over banner</option><option value="separate">Title below banner</option><option value="cover">Cover only (article cards)</option></select></label><label>Vertical crop position<input type="range" min={0} max={100} value={patch.bannerPosition??50} onChange={e=>update(p=>({...p,bannerPosition:Number(e.target.value)}))}/></label></>}
                    {patch.cover?.src&&<><OriginalImage src={patch.cover.src} alt={patch.cover.alt}/><button data-bb-control="button" type="button" disabled={busy} onClick={()=>update(p=>({...p,cover:undefined}))}>Remove cover</button>
                    <label>Alternative text (required)<input data-bb-control="field" maxLength={250} value={patch.cover.alt} onChange={event=>update(p=>({...p,cover:{...p.cover!,alt:event.target.value}}))}/></label>
                    <label>Caption<input data-bb-control="field" maxLength={250} value={patch.cover.caption} onChange={event=>update(p=>({...p,cover:{...p.cover!,caption:event.target.value}}))}/></label></>}
                    <label>{patch.cover?.src?"Replace":"Upload"} cover · PNG, JPEG or WebP up to 5 MB<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={event=>{const file=event.target.files?.[0];event.target.value="";if(file)void upload([file],"cover","",0);}}/></label>
                  </div>
                  <div className={styles.overviewSummary}><h3>Summary</h3><PatchRichEditor compact label="Article summary" value={patch.summaryRich??[]} onChange={summaryRich=>update(p=>({...p,summaryRich,summary:richPlainText(summaryRich).trim()}))} disabled={busy}/></div>
                  <p className={styles.hint}>
                    The article’s link and revision history stay the same when its type or version changes.
                    Publishing does not change the deployed software version.
                  </p>
                  <button data-bb-control="button"
                    onClick={() => setSelected(patch.sections[0]?.id || "")}
                    disabled={!patch.sections.length}
                  >
                    Edit sections <LucideIcon name="arrow-right" size={16} />
                  </button>
                </div>
              ) : active ? (
                <div className={styles.form}>
                  <div className={styles.sectionHead}><label>Section title<input data-bb-control="field" maxLength={120} value={active.title} onChange={e=>editSection(active.id,s=>({...s,title:e.target.value}))}/></label><button data-bb-control="button" type="button" onClick={()=>setOrganizer(true)}>Organize</button></div>
                  {active.changes.map((c,i)=><div key={c.id} className={styles.blockSlot}>
                    {addMenu(active.id,i,active.changes.length>=100)}
                    <article className={styles.changeEditor} onDragOver={e=>e.preventDefault()} onDrop={e=>{if(!dragBlock)return;e.preventDefault();editSection(active.id,s=>{const changes=[...s.changes],from=changes.findIndex(x=>x.id===dragBlock);if(from>=0&&from!==i)changes.splice(i,0,...changes.splice(from,1));return {...s,changes};});setDragBlock(null);}}>
                      <div className={styles.changeHeader}><span draggable={!busy} onDragStart={e=>{setDragBlock(c.id);e.dataTransfer.setData("text/plain",c.id);}} onDragEnd={()=>setDragBlock(null)} className={styles.dragHandle}><span aria-hidden="true">⋮⋮</span>{modernBlocks.find(b=>b.value===c.type)?.label??c.type}</span><details className={styles.blockActions}><summary aria-label="Block actions"><LucideIcon name="ellipsis" size={18}/></summary><div><button data-bb-control="button" disabled={!i||busy} onClick={()=>editSection(active.id,s=>({...s,changes:move(s.changes,i,-1)}))}>Move up</button><button data-bb-control="button" disabled={i===active.changes.length-1||busy} onClick={()=>editSection(active.id,s=>({...s,changes:move(s.changes,i,1)}))}>Move down</button><button data-bb-control="button" disabled={active.changes.length>=100||busy} onClick={()=>duplicate(active,c)}>Duplicate</button><button data-bb-control="button" disabled={busy} onClick={async()=>{if(await confirmAction({title:"Delete block",consequence:"Remove this content block?",confirmLabel:"Delete"}))editSection(active.id,s=>({...s,changes:s.changes.filter(x=>x.id!==c.id)}));}}>Delete</button></div></details></div>
                      <fieldset disabled={busy} className={styles.blockFields}><PatchModernBlock block={c} edit={fields=>editChange(active.id,c.id,v=>({...v,...fields}))} elements={listing.elements} busy={busy} upload={(files,index,comparison)=>upload(files,active.id,c.id,index,comparison)}/></fieldset>
                    </article>
                  </div>)}
                  {addMenu(active.id,active.changes.length,active.changes.length>=100)}
                </div>
              ) : (
                <p>Select a section from the outline.</p>
              )}
            </div>
          </div>
          <div className={styles.mobileActions}>
            <button className="bb-button bb-button--blue" onClick={() => void save("draft")} disabled={writeBusy || (!dirty && patch.revision > 0 && !draftError)}>
              Save Draft
            </button>
            <button className={"bb-button bb-button--primary "+styles.primary} onClick={() => void save("published")} disabled={writeBusy}>
              Publish
            </button>
          </div>
          {settings&&<AdminModal title="Article settings" onClose={()=>setSettings(false)}>{<div className={styles.media}>
                    <strong>More articles carousel</strong>
                    <label>Selection mode<select data-bb-control="field" disabled={busy} value={patch.relatedArticles ? "manual" : "latest"} onChange={event=>update(p=>({...p,relatedArticles:event.target.value==="manual"?[]:undefined}))}><option value="latest">Latest five articles</option><option value="manual">Hand-picked articles</option></select></label>
                    {patch.relatedArticles && Array.from({length:5},(_,index)=><label key={index}>Article {index+1}<select data-bb-control="field" disabled={busy} value={patch.relatedArticles?.[index]??""} onChange={event=>{const key=event.target.value;update(p=>{const keys=[...(p.relatedArticles??[])];if(key)keys[index]=key;else keys.splice(index,1);return {...p,relatedArticles:keys.filter(Boolean)};});}}><option value="">Automatic selection</option>{listing.patches.filter(item=>(item.status==="published"||item.hasLive)&&articleKey(item)!==articleKey(patch)&&(!patch.relatedArticles?.includes(articleKey(item))||patch.relatedArticles[index]===articleKey(item))).map(item=><option key={articleKey(item)} value={articleKey(item)}>{articleTypeLabel(item.articleType)} · v{item.version} — {item.title}</option>)}</select></label>)}
                    <small>Only published articles appear publicly. Empty or unavailable selections are filled with the latest articles.</small>
                  </div>}</AdminModal>}
          {historyOpen&&<AdminModal title="Revision history" wide onClose={()=>setHistoryOpen(false)}>                  {patch.revision > 0 && (
                    <History
                      key={patch.revision}
                      patch={patch}
                      restore={async (old) => {
                        if (
                          writeBusy ||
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
                          version: old.version,
                          articleType: old.articleType,
                          parentVersion: old.parentVersion,
                          title: old.title,
                          summary: old.summary,
                          sections: upgradeArticle(old).sections,
                          format:2, summaryRich:upgradeArticle(old).summaryRich, bannerMode:old.bannerMode, bannerPosition:old.bannerPosition,
                          cover: old.cover,
                          relatedArticles: old.relatedArticles,
                          publishedAt: old.publishedAt,
                          status: "draft",
                        });
                      }}
                    />
                  )}
</AdminModal>}
          {organizer&&<AdminModal title="Organize sections" wide onClose={()=>{setOrganizer(false);setSectionSelection([]);}}>
            <div className={styles.organizer}><input data-bb-control="field" aria-label="Find sections" placeholder="Find section…" value={sectionQuery} onChange={e=>setSectionQuery(e.target.value)}/>
              <div className={styles.inlineTools}><button data-bb-control="button" type="button" onClick={()=>setSectionSelection(patch.sections.map(s=>s.id))}>Select all</button><button data-bb-control="button" type="button" disabled={!sectionSelection.length} onClick={()=>setSectionSelection([])}>Clear selection</button><button data-bb-control="button" type="button" disabled={!sectionSelection.length} onClick={()=>{update(p=>({...p,sections:[...p.sections.filter(s=>sectionSelection.includes(s.id)),...p.sections.filter(s=>!sectionSelection.includes(s.id))]}));setSectionSelection([]);}}>Move to top</button><button data-bb-control="button" type="button" disabled={!sectionSelection.length} onClick={()=>{update(p=>({...p,sections:[...p.sections.filter(s=>!sectionSelection.includes(s.id)),...p.sections.filter(s=>sectionSelection.includes(s.id))]}));setSectionSelection([]);}}>Move to bottom</button><button data-bb-control="button" type="button" disabled={!sectionSelection.length} onClick={async()=>{if(await confirmAction({title:"Delete selected sections",consequence:"Remove the selected sections and their content?",confirmLabel:"Delete sections"})){update(p=>({...p,sections:p.sections.filter(s=>!sectionSelection.includes(s.id))}));if(sectionSelection.includes(selected))setSelected("");setSectionSelection([]);}}}>Delete selected ({sectionSelection.length})</button></div>
              <div className={styles.organizerGrid}>{patch.sections.filter(s=>s.title.toLowerCase().includes(sectionQuery.toLowerCase())).map(s=>{const i=patch.sections.findIndex(x=>x.id===s.id);return <div key={s.id} className={styles.organizerTile} draggable={!busy} onDragStart={e=>{setDragSection(s.id);e.dataTransfer.setData("text/plain",s.id);}} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(dragSection)sectionMove(dragSection,s.id);setDragSection(null);}} onDragEnd={()=>setDragSection(null)}>
                <div className={styles.organizerName}><input data-bb-control="choice" type="checkbox" aria-label={"Select "+s.title} checked={sectionSelection.includes(s.id)} onChange={e=>setSectionSelection(old=>e.target.checked?[...old,s.id]:old.filter(id=>id!==s.id))}/><input data-bb-control="field" aria-label="Section title" maxLength={120} value={s.title} onChange={e=>editSection(s.id,x=>({...x,title:e.target.value}))}/></div><div className={styles.inlineTools}><button data-bb-control="button" type="button" onClick={()=>{selectSection(s.id);setOrganizer(false);}}>Edit</button><select data-bb-control="field" aria-label="Move to position" value={i} onChange={e=>sectionMove(s.id,patch.sections[Number(e.target.value)].id)}>{patch.sections.map((x,j)=><option key={x.id} value={j}>{j+1}</option>)}</select><button data-bb-control="button" disabled={patch.sections.length>=30} onClick={()=>cloneSection(s.id)}>Duplicate</button><button data-bb-control="button" onClick={()=>void removeSection(s.id)}>Delete</button></div>
              </div>;})}</div><button data-bb-control="button" disabled={patch.sections.length>=30} onClick={addSection}>+ Add section</button>
            </div>
          </AdminModal>}
        </>
      )}
    </section>
  );
}
