"use client";
import {SystemState} from "../application/SystemState";
import {LoadingScreen} from "../application/LoadingScreen";

import { LucideIcon } from "../design-system/LucideIcon";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  SUBMISSION_KIND_LABELS, SUBMISSION_STATUS_LABELS, SUBMISSION_KINDS, SUBMISSION_STATUSES,
  type SubmissionKind, type SubmissionStatus,
} from "../../lib/submission-moderation";
import { Surface } from "../design-system/primitives";
import styles from "./AdminFeedbackManagement.module.css";

type Submission = {
  kind: SubmissionKind;
  id: string;
  user_id: string | null;
  player_name: string;
  player_email: string;
  card_id: string | null;
  message: string;
  source_url: string;
  status: SubmissionStatus;
  submitted_at: number;
  updated_at: number;
  reviewed_by: string | null;
  reviewed_at: number | null;
};
type SubmissionList = { submissions: Submission[]; total: number; error?: string };
type Editor = { key: string; status: SubmissionStatus };
const dateLabel = (stamp: number) => new Date(stamp).toLocaleString();

export function AdminFeedbackManagement() {
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingError, setLoadingError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [selectedKey, setSelectedKey] = useState("");
  const [type, setType] = useState<SubmissionKind | "all">("all");
  const [statusFilter, setStatusFilter] = useState<SubmissionStatus | "all">("all");
  const [search, setSearch] = useState("");
  const [mobileDetail,setMobileDetail] = useState(false);
  const [sort,setSort] = useState("Newest");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [editor, setEditor] = useState<Editor>({ key: "", status: "pending" });
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState("");
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadingError("");
    fetch("/api/admin/submissions", { cache: "no-store", signal: controller.signal })
      .then(async (res) => {
        const result = await res.json() as SubmissionList;
        if (!res.ok) throw new Error(result.error || "Could not load submissions.");
        setSubmissions(result.submissions);
        setTotal(result.total);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setLoadingError(error instanceof Error ? error.message : "Could not load submissions.");
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [refresh]);

  const filtered = useMemo(() => {
    const searchTerm = search.trim().toLowerCase();

    const from = fromDate ? new Date(`${fromDate}T00:00:00`).getTime() : -Infinity;
    const to = toDate ? new Date(`${toDate}T23:59:59.999`).getTime() : Infinity;
    return submissions.filter((entry) => (
      (type === "all" || entry.kind === type)
      && (statusFilter === "all" || entry.status === statusFilter)
      && entry.submitted_at >= from && entry.submitted_at <= to
      && (!searchTerm || [entry.message, entry.card_id ?? "", entry.id, entry.player_name, entry.user_id??""].some((s) => s.toLowerCase().includes(searchTerm)))
    )).sort((a,b)=>sort==="Newest"?b.submitted_at-a.submitted_at:a.submitted_at-b.submitted_at);
  }, [submissions, type, statusFilter, fromDate, toDate, search, sort]);

  const selected = filtered.find((entry) => `${entry.kind}:${entry.id}` === selectedKey)
    ?? filtered[0] ?? null;
  const selectedId = selected ? `${selected.kind}:${selected.id}` : "";
  useEffect(() => {
    setEditor({ key: selectedId, status: selected?.status ?? "pending" });
    setSaveError("");
    setSaveMessage("");
  }, [selectedId, selected?.status]);

  const unsaved = selected !== null && editor.key === selectedId
    && editor.status !== selected.status;
  const save = async () => {
    if (!selected || saving || !unsaved) return;
    setSaving(true);
    setSaveMessage("");
    setSaveError("");
    try {
      const response = await fetch("/api/admin/submissions", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({
          kind: selected.kind, id: selected.id, status: editor.status,
        }),
      });
      const result = await response.json() as { error?: string; status?: SubmissionStatus; reviewedAt?: number };
      if (!response.ok) throw new Error(result.error || "Could not save changes.");
      const updated = {
        ...selected, status: result.status ?? editor.status,
        reviewed_at: result.reviewedAt ?? Date.now(),
      };
      setSubmissions((items) => items.map((item) => item.id === selected.id && item.kind === selected.kind ? updated : item));
      setSaveMessage("Review status saved.");
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not save changes.");
    } finally {
      setSaving(false);
    }
  };

  return <section className={styles.section} aria-label="Feedback and Reports administration">
    {total > submissions.length && <p className={styles.note}>Showing the {submissions.length} most recent of {total} submissions. Older entries are not included in these filters or counts.</p>}
    {loading && <LoadingScreen variant="section" label="Loading player submissions…"/>}
    {loadingError && <SystemState variant="section" tone="error" title="Submissions unavailable" description={loadingError} actions={<button className="bb-button bb-button--primary" type="button" onClick={()=>setRefresh(n=>n+1)}>Retry</button>}/>}

    <Surface className={styles.filters}>
      <label>Submission type
        <select value={type} onChange={(e) => setType(e.target.value as SubmissionKind | "all")}>
          <option value="all">All types</option>
          {SUBMISSION_KINDS.map((kind) => <option key={kind} value={kind}>{SUBMISSION_KIND_LABELS[kind]}</option>)}
        </select>
      </label>
      <label>Status
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as SubmissionStatus | "all")}>
          <option value="all">All statuses</option>
          {SUBMISSION_STATUSES.map((status) => <option key={status} value={status}>{SUBMISSION_STATUS_LABELS[status]}</option>)}
        </select>
      </label>
      <label>Search submissions
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Message, Brawler or card ID…" />
      </label>
      <label>Sort<select value={sort} onChange={e=>setSort(e.target.value)}><option>Newest</option><option>Oldest</option></select></label>
      <label>From date
        <input type="date" value={fromDate} max={toDate || undefined} onChange={(e) => setFromDate(e.target.value)} />
      </label>
      <label>To date
        <input type="date" value={toDate} min={fromDate || undefined} onChange={(e) => setToDate(e.target.value)} />
      </label>
      <button type="button" className={styles.clear} onClick={() => {
        setType("all"); setStatusFilter("all"); setSearch(""); setFromDate(""); setToDate("");
      }}>Clear filters</button>
    </Surface>

    <div className={styles.workspace} data-mobile-detail={mobileDetail}>
      <Surface className={styles.inbox}>
        <header><h3>Inbox</h3><span>{filtered.length} of {submissions.length}</span></header>
        <div className={styles.entries} aria-label="Submissions list">
          {filtered.map((entry) => {
            const key = `${entry.kind}:${entry.id}`;
            return <button key={key} type="button" aria-pressed={selectedId === key}
              className={styles.entry} onClick={() => { setSelectedKey(key); setMobileDetail(true); setSaveError(""); setSaveMessage(""); }}>
              <span className={styles.entryTop}><strong>{SUBMISSION_KIND_LABELS[entry.kind]}</strong><small>{dateLabel(entry.submitted_at)}</small></span>
              <span className={styles.entryBody}>{entry.message}</span>
              <span className={styles.entryMeta}>{entry.player_name} · {SUBMISSION_STATUS_LABELS[entry.status]}{entry.card_id ? ` · ${entry.card_id}` : ""}</span>
            </button>;
          })}
          {!loading && !loadingError && filtered.length === 0 && <p className={styles.empty}>No submissions match these filters.</p>}
        </div>
      </Surface>
      <Surface className={styles.detail}>
        <button type="button" className={styles.mobileBack} onClick={()=>setMobileDetail(false)}>Back to submissions</button>
        {selected ? <>
          <div className={styles.detailHeading}>
            <div><span className={styles.typeLabel}>{SUBMISSION_KIND_LABELS[selected.kind]}</span>
              <h3>Submission details</h3></div>
            <span className={styles.currentStatus}>{SUBMISSION_STATUS_LABELS[selected.status]}</span>
          </div>
          <dl className={styles.metadata}>
            <div><dt>Player</dt><dd>{selected.user_id ? <><Link href={`/brawlers/${encodeURIComponent(selected.user_id)}`}>{selected.player_name}</Link></> : "Guest"}</dd></div>
            <div><dt>Submitted</dt><dd>{dateLabel(selected.submitted_at)}</dd></div>
            {selected.card_id&&<div><dt>Related card</dt><dd><Link href={`/compendium?card=${encodeURIComponent(selected.card_id)}`}>{selected.card_id} <LucideIcon name="arrow-up-right" size={16}/></Link></dd></div>}
            <div><dt>Request ID</dt><dd className={styles.mono}>{selected.id}</dd></div>
            {selected.reviewed_at && <div><dt>Last reviewed</dt><dd>{dateLabel(selected.reviewed_at)}</dd></div>}
            {selected.source_url && <div><dt>Page (historical)</dt><dd className={styles.source}>{selected.source_url}</dd></div>}
          </dl>
          <h4>Player message</h4>
          <p className={styles.message}>{selected.message}</p>
          <label className={styles.editorField}>Review status
            <select value={editor.key === selectedId ? editor.status : selected.status}
              disabled={saving} onChange={(e) => setEditor((v) => ({ ...v, status: e.target.value as SubmissionStatus }))}>
              {SUBMISSION_STATUSES.map((status) => <option key={status} value={status}>{SUBMISSION_STATUS_LABELS[status]}</option>)}
            </select>
          </label>
          {saveError && <p className={styles.error} role="alert">{saveError}</p>}
          {saveMessage && <p className={styles.saved} role="status">{saveMessage}</p>}
          <div className={styles.actions}>
            <button type="button" disabled={!unsaved || saving}
              onClick={() => void save()}>{saving ? "Saving…" : "Save review"}</button>
            <button type="button" disabled={!unsaved || saving} onClick={() => setEditor({ key: selectedId, status: selected.status })}>Discard edits</button>
          </div>
        </> : <div className={styles.emptyDetail}>Select a submission to review its details and status.</div>}
      </Surface>
    </div>
  </section>;
}
