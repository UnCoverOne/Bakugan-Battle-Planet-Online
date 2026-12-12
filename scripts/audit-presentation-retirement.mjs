import {execFileSync} from "node:child_process";
import {existsSync,readFileSync} from "node:fs";
import {basename} from "node:path";

// Explicit retired names, not heuristic deletion. Archives and settings
// migration readers are deliberately outside the presentation retirement list.
const retired=[
 "app/gameplay-ui-fixes.css","app/energy-payment.css","app/discard-flip-orientation.css","app/gameplay-card-presentation.css",
 "components/gameplay/ViewportStabilityGuard.tsx","components/gameplay/DiscardPileLayer.module.css",
 "components/gameplay/GameplaySoundLayer.tsx","components/application/UISoundLayer.tsx",
 "components/gameplay/AlternateWinPresentationMobile.module.css","components/gameplay/ChoiceQueueLayer.tsx",
 "components/gameplay/ChoiceQueueLayer.module.css","components/gameplay/BrawlExperienceLayer.module.css",
 "components/gameplay/TieBreakLayerImpl.tsx","components/gameplay/MatchResultDialog.module.css",
];
const obsolete=/\b(?:ALTERNATE_WIN_SETTLED_EVENT|markAlternateWinSettled|alternateWinSettled|useGameplayFocusLease|semanticSoundCues|isLiveMatchTransition|observeProgress|ProgressObservation|batchSnapshot)\b|(?:gameplay-ui-fixes|energy-payment|discard-flip-orientation|gameplay-card-presentation)\.css|(?:^|[/"'])\b(?:GameplaySoundLayer|UISoundLayer|ViewportStabilityGuard|ChoiceQueueLayer|TieBreakLayerImpl|MatchResultDialog)(?:\.tsx|\.module\.css|["'])/m;
const paths=execFileSync("git",["ls-files","-z"],{encoding:"utf8"}).split("\0").filter(Boolean);
const textPaths=paths.filter(p=>/\.(?:[cm]?[jt]sx?|css|html|jsonc?|ya?ml)$/.test(p)&&!p.startsWith("public/")&&p!=="package-lock.json"&&existsSync(p));
const sources=new Map(textPaths.map(p=>[p,readFileSync(p,"utf8")]));
const runtime=[...sources].filter(([p])=>/^(app|components|lib|worker)\//.test(p));
const findings=retired.filter(existsSync);
for(const [p,source] of runtime)if(obsolete.test(source))findings.push(p);
const stale=[];
for(const [p,source] of sources)if(p.startsWith("tests/")){
 for(const line of source.split("\n")){
  const match=line.match(/(?:read(?:FileSync)?\(\s*(?:new URL\(\s*)?)["'](?:\.\.\/)?((?:components\/(?:gameplay|replay|application\/audio)\/|app\/gameplay)[^"']+\.(?:tsx?|css))["']/);
  if(match&&!existsSync(match[1]))stale.push(p+" -> "+match[1]);
 }
}
console.log("Presentation retirement scan: "+runtime.length+" runtime files.");
console.log("Missing presentation test read targets:",[...new Set(stale)]);
// Conservative candidates: a literal reference anywhere in tracked source
// prevents classification as unreferenced. Never automatically delete assets.
const candidates=paths.filter(p=>/^app\/[^/]+\.css$/.test(p)||/^(components\/gameplay\/|components\/replay\/|components\/application\/audio\/).*\.(?:tsx?|css)$/.test(p));
for(const p of candidates){
 const name=basename(p),needle=name.endsWith(".css")?name:name.replace(/\.tsx?$/,"");
 const refs=[...sources].filter(([path,source])=>path!==p&&source.includes(needle)).map(([path])=>path);
 const live=refs.filter(path=>/^(app|components|lib|worker)\//.test(path));
 if(!live.length)console.log("No literal runtime reference:",p,"Other references:",refs.join(", ")||"(none)");
 if(p==="app/gameplay-foundation.css")console.log("Foundation stylesheet references:",refs.join(", ")||"(none)");
}
if(findings.length||stale.length){console.error("Retirement violations:",[...new Set([...findings,...stale])]);process.exit(1);}
console.log("Presentation retirement scan passed.");
