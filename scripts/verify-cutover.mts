import {execFileSync} from "node:child_process";
import {accountCutoverQuery,sessionCutoverQuery,assertCutoverReady} from "../lib/cutover-check";

function verify(query:string,keys:string[]){
  const raw=execFileSync(process.env.WRANGLER_BIN||"wrangler",[
    "d1","execute","DB","--remote","--config","wrangler.jsonc","--yes","--json","--command",query,
  ],{encoding:"utf8"});
  const result=JSON.parse(raw);
  const payload=Array.isArray(result)?result[0]:result;
  if(payload?.success!==true)throw Error("D1 cutover verification failed.");
  assertCutoverReady(payload.results?.[0],keys);
}
verify(sessionCutoverQuery,["online","training"]);
if(process.argv.includes("--after-migrations"))verify(accountCutoverQuery,["pending"]);
console.log("Cutover checks passed.");
