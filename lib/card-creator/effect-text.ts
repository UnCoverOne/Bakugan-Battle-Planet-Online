/** Card-specific formatting, deliberately independent of the editor and canvas. */
export type EffectRun = { text: string; bold?: boolean; italic?: boolean; symbol?: boolean };
export const EFFECT_TEXT_LIMIT = 1500;

type EffectNode = {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: { type: string }[];
  content?: EffectNode[];
};

/** Preserve paragraph boundaries, hard breaks, inline symbol tokens and only supported marks. */
export function effectRunsFromDocument(doc: EffectNode): EffectRun[] {
  const runs: EffectRun[] = [];
  const append = (run: EffectRun) => {
    if (!run.text) return;
    const previous = runs[runs.length - 1];
    if (previous && !previous.symbol && !run.symbol && !!previous.bold === !!run.bold && !!previous.italic === !!run.italic) previous.text += run.text;
    else runs.push(run);
  };
  (doc.content ?? []).forEach((paragraph, index) => {
    if (index) append({ text: "\n" });
    for (const node of paragraph.content ?? []) {
      if (node.type === "hardBreak") append({ text: "\n" });
      else if (node.type === "cardSymbol" && typeof node.attrs?.token === "string") append({ text: node.attrs.token, symbol: true });
      else if (node.type === "text" && node.text) {
        append({ text: node.text, ...(node.marks?.some(m => m.type === "bold") ? { bold: true } : {}), ...(node.marks?.some(m => m.type === "italic") ? { italic: true } : {}) });
      }
    }
  });
  return runs;
}

export function effectTextLength(runs: readonly EffectRun[]) {
  return runs.reduce((length, run) => length + run.text.length, 0);
}

/** Restore an editor document without interpreting any user text as HTML or Markdown. */
export function effectDocumentFromRuns(runs: readonly EffectRun[]) {
  const paragraphs: EffectNode[] = [{ type: "paragraph", content: [] }];
  for (const run of runs) {
    const content = () => paragraphs[paragraphs.length - 1].content!;
    if (run.symbol) {
      content().push({ type: "cardSymbol", attrs: { token: run.text } });
      continue;
    }
    const marks = [...(run.bold ? [{ type: "bold" }] : []), ...(run.italic ? [{ type: "italic" }] : [])];
    run.text.split("\n").forEach((text, index) => {
      if (index) paragraphs.push({ type: "paragraph", content: [] });
      if (text) content().push({ type: "text", text, ...(marks.length ? { marks } : {}) });
    });
  }
  return { type: "doc", content: paragraphs };
}

/** Keep game tokens atomic and split ordinary text only at whitespace or token boundaries. */
export function effectTokens(text: string): string[] {
  return text.replace(/\r\n?/g, "\n").split(/(\[[^\]\n]+\]|<[^<>\n]+>|\n|[^\S\n]+|[^\s\[<]+)/g).filter(Boolean);
}
