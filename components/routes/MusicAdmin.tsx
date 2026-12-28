"use client";
import {SystemState} from "../application/SystemState";
import {LoadingScreen} from "../application/LoadingScreen";
import {useConfirmation} from "../application/ConfirmationProvider";

import { useEffect, useMemo, useRef, useState } from "react";
import { readJsonResponse } from "../../lib/json-response";
import {
  DEFAULT_MUSIC_LEAD_IN_FADE_MS,
  MAX_MUSIC_LEAD_IN_FADE_MS,
  MUSIC_CATEGORIES,
  MUSIC_CATEGORY_LABELS,
  MUSIC_GAIN_MAX_DB,
  MUSIC_GAIN_MIN_DB,
  MUSIC_LIBRARY_UPDATED_EVENT,
  musicGain,
  type MusicCategory,
  type MusicSettings,
  type MusicTrack,
} from "../../lib/music";
import { ActionButton, Field, StatusChip, Surface } from "../design-system/primitives";
import { useAppFields } from "../application/AppProvider";
import { AdminModal } from "./AdminModal";
import { LucideIcon } from "../design-system/LucideIcon";
import styles from "./MusicAdmin.module.css";

type MusicAdminPayload = {
  tracks: MusicTrack[];
  settings: MusicSettings;
  categories: MusicCategory[];
  maxTrackBytes: number;
};

type ErrorPayload = { error?: unknown };

function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function formatDuration(durationMs: number) {
  const seconds = Math.max(0, Math.round(durationMs / 1000));
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

function trackMetadataFromFile(file: File) {
  const stem = file.name.replace(/\.[^.]+$/, "").trim();
  const parts = stem.split(/\s*[—–]\s*|\s+-\s+/).map((part) => part.trim()).filter(Boolean);
  if (parts.length >= 2) {
    return {
      name: parts[0].slice(0, 120),
      artist: parts.slice(1).join(" — ").slice(0, 120),
    };
  }
  return {
    name: stem.replace(/[_-]+/g, " ").trim().slice(0, 120),
    artist: "",
  };
}

function formatBitrate(bitrate: number) {
  return `${Math.max(1, Math.round(bitrate / 1000))} kbps`;
}

async function musicJson<T>(response: Response, fallbackMessage: string): Promise<T> {
  try {
    const result = await readJsonResponse(response, fallbackMessage) as T & ErrorPayload;
    if (!response.ok) {
      throw new Error(typeof result.error === "string" ? result.error : `${fallbackMessage} (HTTP ${response.status}).`);
    }
    return result;
  } catch (cause) {
    const cloudflareError = response.headers.get("cf-error-type");
    if (cloudflareError) {
      throw new Error(`${fallbackMessage} (Cloudflare ${cloudflareError}, HTTP ${response.status}).`);
    }
    throw cause;
  }
}

async function uploadMusicObject(
  uploadId: string,
  body: Blob,
) {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch(
        `/api/admin/music?upload=${encodeURIComponent(uploadId)}`,
        {
          method: "PUT",
          headers: { "content-type": "audio/ogg" },
          body,
        },
      );
      return await musicJson<{ ok: boolean }>(response, "Music upload failed.");
    } catch (cause) {
      lastError = cause;
      if (attempt < 2) {
        await new Promise((resolve) => window.setTimeout(resolve, 250 * (attempt + 1)));
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Music upload failed.");
}

async function readAdminMusic() {
  const response = await fetch("/api/admin/music", { cache: "no-store" });
  return musicJson<MusicAdminPayload>(response, "Music library could not be loaded.");
}

function notifyMusicLibraryUpdated() {
  window.dispatchEvent(new Event(MUSIC_LIBRARY_UPDATED_EVENT));
}

export function MusicAdmin() {
  const { notify } = useAppFields(["notify"]);
  const [data, setData] = useState<MusicAdminPayload | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const confirmAction=useConfirmation();
  const [panel,setPanel]=useState<"import"|"settings"|null>(null);
  const [selected,setSelected]=useState("");
  const [query,setQuery]=useState("");
  const [categoryFilter,setCategoryFilter]=useState<MusicCategory|"all">("all");
  const [availability,setAvailability]=useState("all");
  const [sort,setSort]=useState("name");
  const [preview,setPreview]=useState<string|null>(null);
  const {settings:audioSettings}=useAppFields(["settings"]);
  const audioRef=useRef<HTMLAudioElement>(null);
  const previewTrack=data?.tracks.find(track=>track.id===preview);
  useEffect(()=>{if(audioRef.current&&previewTrack)audioRef.current.volume=musicGain(audioSettings.musicVolume??55,audioSettings.masterVolume??100,previewTrack.gainDb)},[previewTrack,audioSettings]);
  const [source, setSource] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [artist, setArtist] = useState("");
  const [categories, setCategories] = useState<MusicCategory[]>(["battle"]);
  const [enabled, setEnabled] = useState(true);
  const [loop, setLoop] = useState(false);
  const [weight, setWeight] = useState(10);
  const [gainDb, setGainDb] = useState(0);
  const [intenseLeadInSeconds, setIntenseLeadInSeconds] = useState(4);
  const [leadInFadeSeconds, setLeadInFadeSeconds] = useState(DEFAULT_MUSIC_LEAD_IN_FADE_MS / 1_000);
  const [savedLeadInFadeMs, setSavedLeadInFadeMs] = useState(DEFAULT_MUSIC_LEAD_IN_FADE_MS);
  const [savingSettings, setSavingSettings] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState({ value: 0, label: "" });

  const refresh = async () => {
    setLoading(true);
    setError("");
    try {
      const next = await readAdminMusic();
      setData(next);
      setLeadInFadeSeconds(next.settings.leadInFadeMs / 1_000);
      setSavedLeadInFadeMs(next.settings.leadInFadeMs);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Music library could not be loaded.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void refresh(); }, []);

  const toggleCategory = (category: MusicCategory) => {
    setCategories((current) => current.includes(category)
      ? current.filter((item) => item !== category)
      : [...current, category]);
  };

  const importTrack = async () => {
    if (!source || !name.trim() || !categories.length) return;
    let uploadId = "";
    setImporting(true);
    setError("");
    setProgress({ value: .01, label: "Preparing import…" });
    try {
      const { convertMusicFileToOpus } = await import("../../lib/music-import-client");
      const converted = await convertMusicFileToOpus(source, (value, label) => {
        setProgress({ value: .04 + value * .62, label });
      });
      if (data?.maxTrackBytes && converted.blob.size > data.maxTrackBytes) {
        throw new Error(`Converted track is ${formatBytes(converted.blob.size)}; the library limit is ${formatBytes(data.maxTrackBytes)}.`);
      }

      setProgress({ value: .68, label: "Starting optimized upload…" });
      const beginResponse = await fetch("/api/admin/music", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "begin-upload",
          fileName: converted.fileName,
          byteLength: converted.blob.size,
          metadata: {
            name: name.trim(),
            artist: artist.trim(),
            categories,
            enabled,
            loop,
            weight,
            gainDb,
            durationMs: converted.durationMs,
            bitrate: converted.bitrate,
            intenseLeadInMs: Math.round(intenseLeadInSeconds * 1_000),
          },
        }),
      });
      const begun = await musicJson<{ uploadId: string }>(
        beginResponse,
        "Music upload could not be started.",
      );
      uploadId = begun.uploadId;
      setProgress({ value: .72, label: "Streaming optimized track…" });
      await uploadMusicObject(uploadId, converted.blob);

      setProgress({ value: .97, label: "Finalizing track…" });
      const finalizeResponse = await fetch("/api/admin/music", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "finalize-upload", uploadId }),
      });
      const result = await musicJson<{ track: MusicTrack }>(
        finalizeResponse,
        "Music track could not be finalized.",
      );
      uploadId = "";
      notify(`${result.track.name} imported as Opus and added to the music library.`);
      setSource(null);
      setName("");
      setArtist("");
      setIntenseLeadInSeconds(4);
      setProgress({ value: 0, label: "" });
      setPanel(null);
      notifyMusicLibraryUpdated();
      await refresh();
    } catch (cause) {
      if (uploadId) {
        void fetch(`/api/admin/music?upload=${encodeURIComponent(uploadId)}`, { method: "DELETE" }).catch(() => undefined);
      }
      const message = cause instanceof Error ? cause.message : "Track import failed.";
      setError(message);
      notify(message);
    } finally {
      setImporting(false);
    }
  };

  const sorted = useMemo(
    () => (data?.tracks ?? []).filter(track=>(track.name+" "+track.artist).toLowerCase().includes(query.trim().toLowerCase())&&(categoryFilter==="all"||track.categories.includes(categoryFilter))&&(availability==="all"||track.enabled===(availability==="enabled"))).sort((a,b)=>sort==="name"?a.name.localeCompare(b.name):sort==="duration"?a.durationMs-b.durationMs:b.updatedAt-a.updatedAt),
    [data?.tracks,query,categoryFilter,availability,sort],
  );

  const savePlaybackSettings = async () => {
    const leadInFadeMs = Math.round(leadInFadeSeconds * 1_000);
    setSavingSettings(true);
    setError("");
    try {
      const response = await fetch("/api/admin/music", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "settings", leadInFadeMs }),
      });
      const result = await musicJson<{ settings: MusicSettings }>(response, "Music playback settings could not be updated.");
      setData((current) => current ? { ...current, settings: result.settings } : current);
      setLeadInFadeSeconds(result.settings.leadInFadeMs / 1_000);
      setSavedLeadInFadeMs(result.settings.leadInFadeMs);
      notify(`Music lead-in fade set to ${(result.settings.leadInFadeMs / 1_000).toFixed(1)} seconds.`);
      setPanel(null);
      notifyMusicLibraryUpdated();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Music playback settings could not be updated.";
      setError(message);
      notify(message);
    } finally {
      setSavingSettings(false);
    }
  };

  const pendingLeadInFadeMs = Math.round(leadInFadeSeconds * 1_000);
  const leadInFadeValid = Number.isFinite(pendingLeadInFadeMs)
    && pendingLeadInFadeMs >= 0
    && pendingLeadInFadeMs <= MAX_MUSIC_LEAD_IN_FADE_MS;

  return (
    <section className={styles.section}>
      <div className={styles.libraryActions}><ActionButton tone="secondary" onClick={()=>{setLeadInFadeSeconds(savedLeadInFadeMs/1000);setPanel("settings");setPreview(null)}}><LucideIcon name="settings" size={18}/> Playback Settings</ActionButton><ActionButton onClick={()=>{setPanel("import");setPreview(null)}}><LucideIcon name="plus" size={18}/> Import Track</ActionButton></div>
      <div className={styles.libraryToolbar}>
        <Field label="Search tracks"><input data-bb-control="field" type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Track or artist…"/></Field>
        <Field label="Category"><select data-bb-control="field" value={categoryFilter} onChange={e=>setCategoryFilter(e.target.value as MusicCategory|"all")}><option value="all">All categories</option>{MUSIC_CATEGORIES.map(c=><option key={c} value={c}>{MUSIC_CATEGORY_LABELS[c]}</option>)}</select></Field>
        <Field label="Availability"><select data-bb-control="field" value={availability} onChange={e=>setAvailability(e.target.value)}><option value="all">All tracks</option><option value="enabled">Enabled</option><option value="disabled">Disabled</option></select></Field>
        <Field label="Sort"><select data-bb-control="field" value={sort} onChange={e=>setSort(e.target.value)}><option value="name">Name A–Z</option><option value="recent">Recently updated</option><option value="duration">Duration</option></select></Field>
      </div>
      {panel==="settings"&&<AdminModal title="Playback Settings" busy={savingSettings} onClose={()=>setPanel(null)}><div className={styles.importer}>

        <div className={styles.importGrid}>
          <Field label="Lead-in fade" hint="Seconds to fade from silence to the configured in-game volume. Set to 0 for an immediate start.">
            <input data-bb-control="field"
              type="number"
              min={0}
              max={MAX_MUSIC_LEAD_IN_FADE_MS / 1_000}
              step={.5}
              value={leadInFadeSeconds}
              disabled={savingSettings}
              onChange={(event) => setLeadInFadeSeconds(Number(event.target.value))}
            />
          </Field>
        </div>
        <div className={styles.importActions}>
          <ActionButton
            tone="secondary"
            disabled={savingSettings || !leadInFadeValid || pendingLeadInFadeMs === savedLeadInFadeMs}
            onClick={() => void savePlaybackSettings()}
          >
            {savingSettings ? "Saving…" : "Save Playback Settings"}
          </ActionButton>
        </div>
      </div></AdminModal>}

      {panel==="import"&&<AdminModal title="Import Track" busy={importing} onClose={async()=>{if(!source||await confirmAction({title:"Discard import",consequence:"Close the import and discard its selected audio file?",confirmLabel:"Discard"})){setSource(null);setName("");setArtist("");setPanel(null)}}}><div className={styles.importer}>
        <div className={styles.importHeader}>
          <div>

            <p>Conversion is administrator-only and never ships work into the gameplay render loop. Existing .opus files are preserved without re-encoding.</p>
          </div>
          <StatusChip tone="neutral">OPUS · 96 KBPS</StatusChip>
        </div>
        <div className={styles.importGrid}>
          <Field label="Source audio" hint="WAV, FLAC, MP3, AAC/M4A, Ogg, or an existing .opus file supported by this browser.">
            <input
              type="file"
              accept="audio/*,.opus,.wav,.flac,.mp3,.m4a,.aac,.ogg"
              disabled={importing}
              onChange={(event) => {
                const file = event.target.files?.[0] ?? null;
                setSource(file);
                if (file) {
                  const metadata = trackMetadataFromFile(file);
                  if (!name.trim()) setName(metadata.name);
                  if (!artist.trim()) setArtist(metadata.artist);
                }
              }}
            />
          </Field>
          <Field label="Track name">
            <input data-bb-control="field" value={name} maxLength={120} disabled={importing} onChange={(event) => setName(event.target.value)} placeholder="Battle theme" />
          </Field>
          <Field label="Artist">
            <input data-bb-control="field" value={artist} maxLength={120} disabled={importing} onChange={(event) => setArtist(event.target.value)} placeholder="Artist or composer" />
          </Field>
          <Field label="Selection weight" hint="Higher values make the track more likely to be picked.">
            <input data-bb-control="field" type="number" min={1} max={100} value={weight} disabled={importing} onChange={(event) => setWeight(Number(event.target.value))} />
          </Field>
          <Field label="Volume trim" hint={`${MUSIC_GAIN_MIN_DB} dB to +${MUSIC_GAIN_MAX_DB} dB. Preview and gameplay use the same trim curve.`}>
            <input data-bb-control="field" type="number" min={MUSIC_GAIN_MIN_DB} max={MUSIC_GAIN_MAX_DB} step={.5} value={gainDb} disabled={importing} onChange={(event) => setGainDb(Number(event.target.value))} />
          </Field>
          {categories.includes("battle-intense")&&<Field label="Intense lead-in" hint="Seconds the Intense track plays silently before the 6-second crossfade begins.">
            <input data-bb-control="field" type="number" min={0} max={15} step={.5} value={intenseLeadInSeconds} disabled={importing} onChange={(event) => setIntenseLeadInSeconds(Number(event.target.value))} />
          </Field>}
        </div>
        <div className={styles.categoryGroup}>
          <strong>Playback categories</strong>
          <div>
            {MUSIC_CATEGORIES.map((category) => (
              <label key={category}>
                <input data-bb-control="choice" type="checkbox" checked={categories.includes(category)} disabled={importing} onChange={() => toggleCategory(category)} />
                <span>{MUSIC_CATEGORY_LABELS[category]}</span>
              </label>
            ))}
          </div>
        </div>
        <div className={styles.importOptions}>
          <label><input data-bb-control="choice" type="checkbox" checked={enabled} disabled={importing} onChange={(event) => setEnabled(event.target.checked)} /> Enable after import</label>
          <label><input data-bb-control="choice" type="checkbox" checked={loop} disabled={importing} onChange={(event) => setLoop(event.target.checked)} /> Loop this track continuously</label>
        </div>
        {importing ? (
          <div className={styles.progress} role="status">
            <div><span style={{ width: `${Math.round(progress.value * 100)}%` }} /></div>
            <p>{progress.label || "Processing…"}</p>
          </div>
        ) : null}
        <div className={styles.importActions}>
          <ActionButton disabled={!source || !name.trim() || !categories.length || importing} onClick={() => void importTrack()}>
            {importing ? "Processing…" : "Convert & Import"}
          </ActionButton>
        </div>
      </div></AdminModal>}

      {error ? <Surface className={styles.error} role="alert">{error}</Surface> : null}
      {loading ? <LoadingScreen variant="section" label="Loading music library…"/> : null}
      {!loading && !sorted.length ? (
        <SystemState variant="section" tone="empty" title="No tracks" description="No tracks have been imported yet." icon="volume-2"/>
      ) : null}
      <div className={styles.trackList}>
        {sorted.map(track=><div className={styles.libraryRow} key={track.id}><ActionButton tone="secondary" aria-label={`Preview ${track.name}`} onClick={()=>setPreview(old=>old===track.id?null:track.id)}><LucideIcon name={preview===track.id?"x":"play"} size={18}/></ActionButton><div><strong>{track.name}</strong><small>{track.artist||"Unknown artist"} · {formatDuration(track.durationMs)}</small></div><small>{track.categories.map(category=>MUSIC_CATEGORY_LABELS[category]).join(" · ")}</small><small>{track.enabled?"Enabled":"Disabled"}</small><ActionButton tone="secondary" onClick={()=>{setPreview(null);setSelected(track.id)}}>Edit Track</ActionButton></div>)}
      </div>
      {previewTrack&&<div className={styles.sharedPreview}><strong>{previewTrack.name}</strong><audio key={previewTrack.id} ref={audioRef} autoPlay controls src={"/api/admin/music?track="+encodeURIComponent(previewTrack.id)}/><ActionButton tone="quiet" onClick={()=>setPreview(null)}>Close preview</ActionButton></div>}
      {data?.tracks.find(track=>track.id===selected)&&<TrackEditor key={selected} track={data.tracks.find(track=>track.id===selected)!} onChanged={refresh} onClose={()=>setSelected("")}/>}
    </section>
  );
}

function TrackEditor({ track, onChanged,onClose }: { track: MusicTrack; onChanged: () => Promise<void>;onClose:()=>void }) {
  const confirmAction=useConfirmation();
  const { notify, settings } = useAppFields(["notify", "settings"]);
  const [draft, setDraft] = useState(track);
  const [busy, setBusy] = useState(false);
  const previewRef = useRef<HTMLAudioElement | null>(null);
  const previewVolume = musicGain(
    settings.musicVolume ?? 55,
    settings.masterVolume ?? 100,
    draft.gainDb,
  );
  useEffect(() => setDraft(track), [track]);
  useEffect(() => {
    if (previewRef.current) previewRef.current.volume = previewVolume;
  }, [previewVolume]);

  const changed = JSON.stringify({
    name: draft.name,
    artist: draft.artist,
    enabled: draft.enabled,
    categories: draft.categories,
    weight: draft.weight,
    loop: draft.loop,
    gainDb: draft.gainDb,
    intenseLeadInMs: draft.intenseLeadInMs,
  }) !== JSON.stringify({
    name: track.name,
    artist: track.artist,
    enabled: track.enabled,
    categories: track.categories,
    weight: track.weight,
    loop: track.loop,
    gainDb: track.gainDb,
    intenseLeadInMs: track.intenseLeadInMs,
  });

  const patch = <K extends keyof MusicTrack>(key: K, value: MusicTrack[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
  };

  const save = async () => {
    setBusy(true);
    try {
      const response = await fetch("/api/admin/music", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id: track.id,
          name: draft.name,
          artist: draft.artist,
          enabled: draft.enabled,
          categories: draft.categories,
          weight: draft.weight,
          loop: draft.loop,
          gainDb: draft.gainDb,
          intenseLeadInMs: draft.intenseLeadInMs,
        }),
      });
      const result = await musicJson<{ track: MusicTrack }>(response, "Track could not be updated.");
      notify(`${result.track.name} updated.`);
      notifyMusicLibraryUpdated();
      await onChanged();onClose();
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : "Track could not be updated.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!await confirmAction({title:"Delete track",objectName:track.name,consequence:"Permanently delete this track and its stored audio?",confirmLabel:"Delete Track"})) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/admin/music?id=${encodeURIComponent(track.id)}`, { method: "DELETE" });
      await musicJson<{ ok: boolean }>(response, "Track could not be deleted.");
      notify(`${track.name} deleted from the music library.`);
      notifyMusicLibraryUpdated();
      await onChanged();onClose();
    } catch (cause) {
      notify(cause instanceof Error ? cause.message : "Track could not be deleted.");
    } finally {
      setBusy(false);
    }
  };

  const toggleCategory = (category: MusicCategory) => {
    patch("categories", draft.categories.includes(category)
      ? draft.categories.filter((item) => item !== category)
      : [...draft.categories, category]);
  };

  return (
    <AdminModal title="Edit Track" busy={busy} onClose={async()=>{if(!changed||await confirmAction({title:"Discard changes",consequence:"Unsaved changes to this track will be lost.",confirmLabel:"Discard"}))onClose()}}><div className={styles.track}>
      <div className={styles.trackTop}>
        <div>
          <div className={styles.trackTitle}>
            <input data-bb-control="field" aria-label="Track name" maxLength={120} value={draft.name} onChange={(event) => patch("name", event.target.value)} />
          </div>
          <p>{draft.artist ? `${draft.artist} · ` : ""}{formatDuration(track.durationMs)} · Opus {formatBitrate(track.bitrate)} · {formatBytes(track.bytes)}</p>
        </div>
        <label className={styles.enabledToggle}>
          <input data-bb-control="choice" type="checkbox" checked={draft.enabled} onChange={(event) => patch("enabled", event.target.checked)} />
          <span>Enabled</span>
        </label>
      </div>

      <audio
        ref={previewRef}
        className={styles.preview}
        controls
        preload="none"
        src={"/api/admin/music?track="+encodeURIComponent(track.id)}
        title={`Preview at in-game volume: ${Math.round(previewVolume * 100)}%`}
      >
        Your browser does not support audio preview.
      </audio>

      <div className={styles.categoryGroup}>
        <strong>Categories</strong>
        <div>
          {MUSIC_CATEGORIES.map((category) => (
            <label key={category}>
              <input data-bb-control="choice" type="checkbox" checked={draft.categories.includes(category)} onChange={() => toggleCategory(category)} />
              <span>{MUSIC_CATEGORY_LABELS[category]}</span>
            </label>
          ))}
        </div>
      </div>

      <div className={styles.trackControls}>
        <Field label="Artist">
          <input data-bb-control="field" maxLength={120} value={draft.artist} onChange={(event) => patch("artist", event.target.value)} placeholder="Artist or composer" />
        </Field>
        <Field label="Weight">
          <input data-bb-control="field" type="number" min={1} max={100} value={draft.weight} onChange={(event) => patch("weight", Number(event.target.value))} />
        </Field>
        <Field label="Volume trim" hint={`Preview uses current Music (${settings.musicVolume ?? 55}%) and Master (${settings.masterVolume ?? 100}%) volume settings.`}>
          <input data-bb-control="field" type="number" min={MUSIC_GAIN_MIN_DB} max={MUSIC_GAIN_MAX_DB} step={.5} value={draft.gainDb} onChange={(event) => patch("gainDb", Number(event.target.value))} />
        </Field>
        {draft.categories.includes("battle-intense")&&<Field label="Intense lead-in" hint="Silent buildup before the Battle → Intense crossfade.">
          <input data-bb-control="field" type="number" min={0} max={15} step={.5} value={draft.intenseLeadInMs / 1000} onChange={(event) => patch("intenseLeadInMs", Math.round(Number(event.target.value) * 1000))} />
        </Field>}
        <label className={styles.loopToggle}><input data-bb-control="choice" type="checkbox" checked={draft.loop} onChange={(event) => patch("loop", event.target.checked)} /> Loop continuously</label>
      </div>

      <div className={styles.actions}>
        <button className={"bb-button bb-button--danger "+styles.delete} disabled={busy} onClick={() => void remove()}>Delete</button>
        <ActionButton tone="save" disabled={busy || !changed || !draft.name.trim() || !draft.categories.length} onClick={() => void save()}>
          {busy ? "Saving…" : "Save Changes"}
        </ActionButton>
      </div>
    </div></AdminModal>
  );
}
