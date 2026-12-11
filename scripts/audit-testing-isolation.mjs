import {execFileSync} from "node:child_process";
import {existsSync,readFileSync} from "node:fs";
const read=path=>readFileSync(path,"utf8");
const paths=execFileSync("git",["ls-files","-z","lib/testing","components/testing","app/(workspace)/admin/testing"],{encoding:"utf8"}).split("\0").filter(path=>/\.[jt]sx?$/.test(path)&&existsSync(path));
if(!paths.length)throw Error("Testing implementation not found.");
const errors=[];
for(const path of paths){
 const source=read(path);
 if((path!=="lib/testing/browser-library.ts"&&/\blocalStorage\b/.test(source))||/\b(?:installManagedMatch|clearManagedMatch|setMatch|setReplay|finalizeTrainingResult|flushTraining|applyCardOverrides|matchStore|GameplayRuntime|MatchStateCoordinator|fetch|WebSocket)\b|bbp-active-match-v1|bbp-player-id|\/api\/(?:match|lobby|replay|user-data)/.test(source))errors.push(path+": prohibited live runtime or persistence dependency.");
}
const old=read("app/game-screen-lab/page.tsx");
if(!old.includes('redirect("/admin?tab=testing")')||/localStorage|setInterval|GameScreen\s*from/.test(old))errors.push("Former screen lab is not retired.");
const oldHandoff=read("app/game-screen-lab/card/page.tsx");
if(!oldHandoff.includes('redirect("/admin/testing")')||existsSync("components/card-editor/CardTestHandoff.tsx"))errors.push("Former draft handoff is not retired.");
if(!read("app/(workspace)/admin/testing/page.tsx").includes('user?.roles.includes("administrator")'))errors.push("Server authorization missing.");
if(!read("components/testing/TestingWorkspace.tsx").includes('authUser?.roles?.includes("administrator")'))errors.push("Client authorization missing.");
if(errors.length)throw Error(errors.join("\n"));
console.log("Testing isolation and retirement audit passed ("+paths.length+" source files).");
