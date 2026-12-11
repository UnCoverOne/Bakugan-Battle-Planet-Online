import type { PresentationDiagnostic } from "../game-screen-v2/animation/core/observation";

export type PresentationRecordingRow = PresentationDiagnostic & { id: number; at: number };
const LIMIT = 160;

export class PresentationRecording {
  private entries: readonly PresentationRecordingRow[] = [];
  private listeners = new Set<() => void>();
  private origin: number | undefined;
  private sequence = 0;

  getSnapshot = () => this.entries;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  observe = (entry: PresentationDiagnostic) => {
    const now = performance.now();
    this.origin ??= now;
    this.entries = [...this.entries.slice(-(LIMIT - 1)), { ...entry, id: ++this.sequence, at: Math.round(now - this.origin) }];
    for (const listener of this.listeners) listener();
  };

  clear = () => {
    this.entries = [];
    this.origin = undefined;
    for (const listener of this.listeners) listener();
  };
}
