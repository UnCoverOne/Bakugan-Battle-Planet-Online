export type PresentationDiagnostic = {
  source: "event" | "motion" | "audio" | "environment";
  label: string;
  status?: string;
  elapsedMs?: number;
  detail?: Record<string, string | number | boolean | null>;
};
export type PresentationObserver = (entry: PresentationDiagnostic) => void;

export function reportPresentation(observer: PresentationObserver | undefined, entry: PresentationDiagnostic) {
  try { observer?.(entry); } catch { /* diagnostic observers cannot alter gameplay */ }
}
