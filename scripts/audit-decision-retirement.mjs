import {readdirSync,readFileSync,existsSync} from "node:fs";
import {join} from "node:path";
const retired=["ChoiceQueueLayer","MatchDecisionLayer","data-choice-target-valid"];
const failures=[];
function scan(dir){
  if(!existsSync(dir))return;
  for(const entry of readdirSync(dir,{withFileTypes:true})){
    const path=join(dir,entry.name);
    if(entry.isDirectory())scan(path);
    else if(/\.(tsx?|jsx?|css|mjs)$/.test(path)){
      const source=readFileSync(path,"utf8");
      for(const token of retired)if(path.includes(token)||source.includes(token))failures.push(path+": "+token);
    }
  }
}
for(const dir of ["app","components","lib"])scan(dir);
if(failures.length){console.error(failures.join("\n"));process.exitCode=1;}
else console.log("Decision retirement audit: no legacy windows or targeting attributes remain.");
