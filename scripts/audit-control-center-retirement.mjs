import {execFileSync} from "node:child_process";
import {existsSync,readFileSync} from "node:fs";
const retired=["lib/public-deck-cache.ts","components/application/AdminControlCentre.tsx"];
const obsolete=/\b(?:BUNDLED_OFFLINE_PUBLIC_DECKS|OFFLINE_PUBLIC_DECK_SLOT_IDS|PUBLIC_DECKS|PublicDeckFallbackSync|offlineFallbackDecks|offlineFallbackRevision)\b|public-deck-cache|admin-offline:/;
const paths=execFileSync("git",["ls-files","-z","app","components","lib","worker"],{encoding:"utf8"}).split("\0").filter(p=>/\.(?:[cm]?[jt]sx?|css)$/.test(p));
const findings=retired.filter(existsSync);
for(const p of paths)if(existsSync(p)&&obsolete.test(readFileSync(p,"utf8")))findings.push(p);
if(findings.length){console.error("Retired Control Center code remains:",findings);process.exit(1);}
console.log("Control Center retirement scan passed ("+paths.length+" runtime files).");
