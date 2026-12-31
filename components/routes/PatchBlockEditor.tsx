import { OriginalImage } from "../media/OriginalImage";
import type { PatchChange, PatchImage, ManagedPatch } from "../../lib/patch-notes-server";
import { useState } from "react";
import {articleKey} from "../../lib/patch-notes-presentation";
import { PatchHeading, PatchBody } from "./PatchBody";
import { ResponsiveArticlePreview } from "./ArticleFramingEditor";
import styles from "./AdminPatchEditor.module.css";

export const blocks = [
  { value: "paragraph", label: "Paragraph" },
  { value: "list", label: "List" },
  { value: "heading", label: "Subheading" },
  { value: "notice", label: "Notice" },
  { value: "image", label: "Image" },
  { value: "comparison", label: "Image comparison" },
  { value: "textComparison", label: "Text comparison" },
] as const;
export function PatchBlockEditor({
  block,
  edit,
  upload,
}: {
  block: PatchChange;
  edit: (fields: Partial<PatchChange>) => void;
  upload: (file: File, index: number) => void;
}) {
  if (block.images)
    return (
      <div className={block.images.length === 2 ? styles.two : styles.form}>
        {block.images.map((image, index) => {
          const update = (fields: Partial<PatchImage>) =>
            edit({ images: block.images?.map((img, i) => (i === index ? { ...img, ...fields } : img)) });
          return (
            <div key={index} className={styles.media}>
              <strong>{block.type === "comparison" ? (index ? "After" : "Before") : "Image"}</strong>
              {image.src && (
                <>
                  <OriginalImage src={image.src} alt={image.alt} />
                  <button data-bb-control="button" onClick={() => update({ src: "", caption: "", alt: "" })}>Remove image</button>
                </>
              )}
              <label>
                {image.src ? "Replace" : "Upload"} · PNG, JPEG or WebP up to 5 MB
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) upload(file, index);
                  }}
                />
              </label>
              <label>
                Alternative text (required)
                <input data-bb-control="field" maxLength={250} value={image.alt} onChange={(e) => update({ alt: e.target.value })} />
              </label>
              <label>
                Caption
                <input data-bb-control="field"
                  maxLength={250}
                  value={image.caption}
                  onChange={(e) => update({ caption: e.target.value })}
                />
              </label>
            </div>
          );
        })}
      </div>
    );
  if (block.type === "heading")
    return (
      <label>
        Subheading
        <input data-bb-control="field" maxLength={160} value={block.title} onChange={(e) => edit({ title: e.target.value })} />
      </label>
    );
  if (block.type === "textComparison")
    return (
      <>
        <label>
          Title
          <input data-bb-control="field" maxLength={160} value={block.title} onChange={(e) => edit({ title: e.target.value })} />
        </label>
        <div className={styles.two}>
          {(["before", "after"] as const).map((key) => (
            <label key={key}>
              {key === "before" ? "Before" : "After"}
              <textarea data-bb-control="field"
                rows={4}
                maxLength={4000}
                value={block[key]}
                onChange={(e) => edit({ [key]: e.target.value })}
              />
            </label>
          ))}
        </div>
      </>
    );
  return (
    <label>
      {block.type === "list" ? "List · one item per line" : "Text"}
      <textarea data-bb-control="field"
        maxLength={8000}
        rows={5}
        value={block.explanation}
        onChange={(e) => edit({ explanation: e.target.value })}
      />
      <small>**bold** · *italic* · [link](https://…) · {block.explanation.length}/8000</small>
    </label>
  );
}

export function ArticlePreview({ patch }: { patch: ManagedPatch }) {
  return (
    <div className={styles.articlePreview}>
      <ResponsiveArticlePreview><PatchHeading patch={patch} /><PatchBody patch={patch} preview /></ResponsiveArticlePreview>
    </div>
  );
}
type Revision = Pick<ManagedPatch, "revision" | "updatedAt" | "title" | "status">;
export function History({ patch, restore }: { patch: ManagedPatch; restore: (value: ManagedPatch) => void }) {
  const [rows, setRows] = useState<Revision[]>([]);
  const [old, setOld] = useState<ManagedPatch>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  async function load(revision?: number) {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(
        "/api/admin/patch-notes?history=" +
          encodeURIComponent(articleKey(patch)) +
          (revision === undefined ? "" : "&revision=" + revision),
        { cache: "no-store" },
      );
      const result = (await res.json()) as { patch: ManagedPatch; history: Revision[]; error?: string };
      if (!res.ok) throw Error(result.error || "Unable to load history.");
      if (revision === undefined) {
        setRows(result.history);
        setOld(undefined);
        setOpen(true);
      } else setOld(result.patch);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load history.");
    } finally {
      setLoading(false);
    }
  }
  return (
    <div className={styles.revisions}>
      <button data-bb-control="button" disabled={loading} onClick={() => (open ? setOpen(false) : void load())}>
        {open ? "Close history" : "Revision history"}
      </button>
      {error && <p role="alert">{error}</p>}
      {open && (
        <>
          {!rows.length && <p>No earlier revisions saved.</p>}
          {rows.length > 0 && (
            <select data-bb-control="field"
              aria-label="Previous revision"
              value={old?.revision ?? ""}
              disabled={loading}
              onChange={(e) => void load(Number(e.target.value))}
            >
              <option value="" disabled>
                Compare with…
              </option>
              {rows.map((r) => (
                <option key={r.revision} value={r.revision}>
                  #{r.revision} · {r.status} ·{" "}
                  {r.updatedAt ? new Date(r.updatedAt).toLocaleString() : "Original"} · {r.title}
                </option>
              ))}
            </select>
          )}
          {old && (
            <>
              <div className={styles.two}>
                <div>
                  <strong>Revision {old.revision}</strong>
                  <ArticlePreview patch={old} />
                </div>
                <div>
                  <strong>Current</strong>
                  <ArticlePreview patch={patch} />
                </div>
              </div>
              <button data-bb-control="button" onClick={() => restore(old)}>Restore as draft</button>
            </>
          )}
        </>
      )}
    </div>
  );
}
