import {readFileSync, readdirSync} from "node:fs";
import {dirname, join, relative, resolve} from "node:path";
import ts from "typescript";

const files=new Set(["app","components","lib","worker"].flatMap(root=>
  readdirSync(root,{recursive:true}).filter(file=>/\.[jt]sx?$/.test(file)).map(file=>join(root,file))));
const graph=new Map();
const failures=new Set();
for(const file of files){
  if(/\.jsx?$/.test(file)) failures.add("Unchecked application source "+file);
  const source=ts.createSourceFile(file,readFileSync(file,"utf8"),ts.ScriptTarget.Latest);
  const edges=[];
  for(const node of source.statements){
    if(!ts.isImportDeclaration(node)&&!ts.isExportDeclaration(node))continue;
    const spec=node.moduleSpecifier?.text;
    if(!spec||(!spec.startsWith(".")&&!spec.startsWith("@/")))continue;
    const clause=node.importClause;
    const names=clause?.namedBindings??node.exportClause;
    if(node.isTypeOnly||clause?.isTypeOnly||(!clause?.name&&names?.elements?.length&&names.elements.every(item=>item.isTypeOnly)))continue;
    const base=relative(process.cwd(),resolve(spec.startsWith("@/")?spec.slice(2):join(dirname(file),spec)));
    const target=[base,...[".ts",".tsx","/index.ts","/index.tsx"].map(ext=>base.replace(/\.js$/,"")+ext)].find(path=>files.has(path));
    if(!target)continue;
    if(file.startsWith("lib/")&&target.startsWith("components/")) failures.add(file+" imports UI "+target);
    edges.push(target);
  }
  graph.set(file,edges);
}
// Type-only references and dynamic feature entry points do not load at startup.
const shell=["components/application/AppShell.tsx","components/application/AppProvider.tsx"];
const reached=new Set();
for(const file of shell){
  if(reached.has(file))continue;
  reached.add(file);
  if(["lib/data.ts","lib/content/catalogue.ts","lib/game.ts"].includes(file)){
    failures.add("Application shell loads "+file+" eagerly");
  }
  shell.push(...graph.get(file));
}
const stack=[],done=new Set();
function visit(file){
  if(done.has(file))return;
  const index=stack.indexOf(file);
  if(index!==-1){failures.add("Runtime cycle "+[...stack.slice(index),file].join(" -> "));return;}
  stack.push(file);
  for(const target of graph.get(file))visit(target);
  stack.pop();
  done.add(file);
}
for(const file of files)visit(file);
if(failures.size){console.error([...failures].join("\n"));process.exitCode=1;}
else console.log("Architecture verified across "+files.size+" application modules.");
