import {existsSync,readFileSync} from "node:fs";
import {execFileSync} from "node:child_process";
const retired=["components/card-editor/CardEditor.tsx","components/card-editor/CardEditor.module.css","app/tools/card-editor/page.module.css"];
const violations=retired.filter(existsSync);
const paths=execFileSync("git",["ls-files","-z","app","components","lib","worker"],{encoding:"utf8"}).split("\0").filter(path=>/\.(?:tsx?|jsx?|css)$/.test(path)&&existsSync(path));
for(const path of paths){
 const source=readFileSync(path,"utf8");
 if(/components\/card-editor\/CardEditor|\.\/CardEditor\.module\.css|CARD AUTHORING WORKBENCH|STEP 28.*AUTHORING AND VALIDATION|Card record \(JSON\)/.test(source))violations.push(path);
}
if(!readFileSync("app/tools/card-editor/page.tsx","utf8").includes('redirect("/compendium")'))violations.push("Legacy route is not a redirect");
if(violations.length)throw Error("Retired card editor elements remain: "+[...new Set(violations)].join(", "));
console.log("Card editor retirement scan passed ("+paths.length+" runtime files).");
