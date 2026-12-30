/** Version 2 article content. A constrained tree, never arbitrary HTML. */
export type CatalogueReference = { kind: "card" | "bakugan" | "core"; id: string };
export type RichAttributes = {
  color?: string; background?: string; fontSize?: number; fontFamily?: "sans-serif"|"serif"|"monospace";
  align?: "left"|"center"|"right"|"justify"; lineHeight?: number; spaceBefore?: number; spaceAfter?: number; indent?: number;
  listStyle?: string; start?: number; colspan?: number; rowspan?: number; notice?: "info"|"success"|"warning"|"important";
};
export type RichNode = { tag: "text"; text: string } | { tag: "reference"; reference: CatalogueReference } | {
  tag: "p"|"h3"|"h4"|"strong"|"em"|"u"|"s"|"ul"|"ol"|"li"|"blockquote"|"aside"|"hr"|"br"|"table"|"tbody"|"tr"|"td"|"th"|"a"|"span"|"mark"|"sup"|"sub"|"code"|"h5";
  children: RichNode[]; href?: string; attrs?: RichAttributes;
};
export type ArticleComparison = { title: string; before: string; after: string; beforeRich?: RichNode[]; afterRich?: RichNode[]; beforeLabel: string; afterLabel: string; mode: "text"|"value"|"image"; highlight: boolean; images?: {src:string;alt:string;caption:string}[] };
const tags = new Set(["p","h3","h4","strong","em","u","s","ul","ol","li","blockquote","aside","hr","br","table","tbody","tr","td","th","a","span","mark","sup","sub","code","h5"]);
export function safeArticleHref(value: unknown): string | undefined {
  if(typeof value !== "string" || value.length > 2000 || /[\s\\]/.test(value)) return;
  if(value.startsWith("/") && !value.startsWith("//")) return value;
  try { const url=new URL(value); if(url.protocol==="https:"||url.protocol==="http:") return value; } catch {}
}
export function cleanReference(raw: unknown): CatalogueReference | undefined {
  if(!raw || typeof raw!=="object")return;
  const {kind,id}=raw as Record<string,unknown>;
  if((kind==="card"||kind==="bakugan"||kind==="core") && typeof id==="string" && /^[A-Za-z0-9_.:-]{1,160}$/.test(id))return {kind,id};
}
/** Only known values are persisted; never accept arbitrary CSS. */
export function cleanRichAttributes(raw: unknown, tag: string): RichAttributes {
  const a = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const out: RichAttributes = {};
  const color = (v: unknown) => {
    if(typeof v!=="string")return;
    if(/^#[0-9a-f]{6}$/i.test(v))return v.toLowerCase();
    const rgb=/^rgb\(\s*(\d{1,3}),\s*(\d{1,3}),\s*(\d{1,3})\s*\)$/i.exec(v);
    if(rgb&&rgb.slice(1).every(n=>Number(n)<=255))return "#"+rgb.slice(1).map(n=>Number(n).toString(16).padStart(2,"0")).join("");
  };
  const number = (v: unknown, min: number, max: number) => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : undefined;
  if (tag === "span" || tag === "mark") {
    const c=color(a.color), b=color(a.background), size=number(a.fontSize,12,32);
    if(c)out.color=c;if(b)out.background=b;if(size)out.fontSize=size;
    if(a.fontFamily==="sans-serif"||a.fontFamily==="serif"||a.fontFamily==="monospace")out.fontFamily=a.fontFamily;
  }
  if (["p","h3","h4","h5","td","th"].includes(tag)) {
    if(a.align==="left"||a.align==="center"||a.align==="right"||a.align==="justify")out.align=a.align;
    for(const key of ["lineHeight","spaceBefore","spaceAfter","indent"] as const){
      const v=number(a[key],key==="lineHeight"?1:0,key==="lineHeight"?2:key==="indent"?4:32);if(v!==undefined)out[key]=v;
    }
  }
  if(tag==="ul"||tag==="ol"){
    if(typeof a.listStyle==="string"&&(tag==="ul"?["disc","circle","square"]:["decimal","lower-alpha","upper-alpha","lower-roman","upper-roman"]).includes(a.listStyle))out.listStyle=a.listStyle;
    const start=number(a.start,1,10000);if(tag==="ol"&&start&&Number.isInteger(start))out.start=start;
  }
  if(tag==="td"||tag==="th")for(const key of ["colspan","rowspan"] as const){const v=number(a[key],1,100);if(v&&Number.isInteger(v))out[key]=v;}
  if(tag==="aside"&&(a.notice==="info"||a.notice==="success"||a.notice==="warning"||a.notice==="important"))out.notice=a.notice;
  return out;
}
export function richAttributeStyle(a: RichAttributes = {}) {
  return {color:a.color,backgroundColor:a.background,fontSize:a.fontSize===undefined?undefined:a.fontSize+"px",fontFamily:a.fontFamily,
    textAlign:a.align,lineHeight:a.lineHeight,marginBlockStart:a.spaceBefore===undefined?undefined:a.spaceBefore+"px",marginBlockEnd:a.spaceAfter===undefined?undefined:a.spaceAfter+"px",
    paddingInlineStart:a.indent===undefined?undefined:"min("+a.indent*1.25+"em, 15vw)",listStyleType:a.listStyle};
}
export function cleanRichText(raw: unknown): RichNode[] {
  let count=0, chars=0;
  function clean(nodes:unknown,depth:number):RichNode[] {
    if(!Array.isArray(nodes)||depth>16)return [];
    return nodes.flatMap((raw):RichNode[]=>{
      if(++count>3000)throw new Error("Too many rich text elements.");
      if(!raw||typeof raw!=="object")return [];
      const n=raw as Record<string,unknown>;
      if(n.tag==="text"&&typeof n.text==="string"){
        chars+=n.text.length;if(chars>32000)throw new Error("Rich text exceeds 32,000 characters.");
        return [{tag:"text",text:n.text}];
      }
      if(n.tag==="reference"){const reference=cleanReference(n.reference);return reference?[{tag:"reference",reference}]:[];}
      if(typeof n.tag!=="string"||!tags.has(n.tag))return [];
      const tag=n.tag as Exclude<RichNode,{tag:"text"}|{tag:"reference"}>["tag"];
      const children=tag==="hr"||tag==="br"?[]:clean(n.children,depth+1);
      const href=tag==="a"?safeArticleHref(n.href):undefined;
      if(tag==="a"&&!href)return children;
      const attrs=cleanRichAttributes(n.attrs,tag);
      return [{tag,children,...(href?{href}:{}),...(Object.keys(attrs).length?{attrs}:{})}];
    });
  }
  return clean(raw,0);
}
export function richPlainText(nodes:readonly RichNode[]):string {
  return nodes.map(n=>n.tag==="text"?n.text:n.tag==="reference"?n.reference.id:n.tag==="br"?"\n":richPlainText(n.children)+(["p","li","h3","h4","h5","tr","aside","blockquote"].includes(n.tag)?"\n":"")).join("");
}
export function hasArticleContent(nodes:readonly RichNode[]):boolean{
  return nodes.some(n=>n.tag==="text"?!!n.text.trim():n.tag==="reference"?true:["h3","h4","h5","hr","br"].includes(n.tag)?false:hasArticleContent(n.children));
}
export const textNode=(text:string):RichNode=>({tag:"text",text});
export const paragraph=(text:string):RichNode=>({tag:"p",children:[textNode(text)]});
/** Preserve the limited historical inline markup without interpreting arbitrary HTML. */
export function legacyInline(text:string):RichNode[]{
  return text.split(/(\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\((?:https?:\/\/|\/(?!\/))[^\s)]+\))/g).filter(Boolean).map(part=>{
    if(part.startsWith("**")&&part.endsWith("**"))return {tag:"strong",children:[textNode(part.slice(2,-2))]};
    if(part.startsWith("*")&&part.endsWith("*"))return {tag:"em",children:[textNode(part.slice(1,-1))]};
    const at=part.indexOf("](");const href=at>0&&part.endsWith(")")?safeArticleHref(part.slice(at+2,-1)):undefined;
    return href?{tag:"a",href,children:[textNode(part.slice(1,at))]}:textNode(part);
  });
}
export function comparisonDiff(before:string,after:string) {
  const tokenize=(s:string)=>s.match(/\[[^\]]+\]|\s+|[^\s\[]+|\[/g)??[];
  const a=tokenize(before),b=tokenize(after);
  if(a.length*b.length>1000000)return {before:a.map(text=>({text,changed:false})),after:b.map(text=>({text,changed:false}))};
  const width=b.length+1,dp=new Uint16Array((a.length+1)*width);
  for(let i=a.length-1;i>=0;i--)for(let j=b.length-1;j>=0;j--)dp[i*width+j]=a[i]===b[j]?1+dp[(i+1)*width+j+1]:Math.max(dp[(i+1)*width+j],dp[i*width+j+1]);
  const left=a.map(text=>({text,changed:true})),right=b.map(text=>({text,changed:true}));
  let i=0,j=0;while(i<a.length&&j<b.length){if(a[i]===b[j]){left[i++].changed=false;right[j++].changed=false;}else if(dp[(i+1)*width+j]>=dp[i*width+j+1])i++;else j++;}
  const merge=(parts:typeof left)=>parts.reduce<typeof left>((out,p)=>{const prev=out.at(-1);if(prev&&prev.changed===p.changed)prev.text+=p.text;else out.push({...p});return out;},[]);
  return {before:merge(left),after:merge(right)};
}
