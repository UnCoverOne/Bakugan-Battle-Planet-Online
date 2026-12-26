import {readFileSync,readdirSync} from "node:fs";
import path from "node:path";
import ts from "typescript";
import {gzipSync} from "node:zlib";

const root="dist/client";
const js=readdirSync(root,{recursive:true}).filter(file=>file.endsWith(".js"));
const cache=new Map();
function collect(file,seen){
  if(seen.has(file))return;
  seen.add(file);
  if(!cache.has(file)){
    const source=readFileSync(path.join(root,file),"utf8");
    const ast=ts.createSourceFile(file,source,ts.ScriptTarget.Latest);
    const imports=ast.statements.filter(node=>ts.isImportDeclaration(node)||ts.isExportDeclaration(node))
      .map(node=>node.moduleSpecifier?.text).filter(spec=>spec?.startsWith("."))
      .map(spec=>path.join(path.dirname(file),spec));
    cache.set(file,{imports,size:gzipSync(source).length});
  }
  for(const child of cache.get(file).imports)collect(child,seen);
}
// Include the shell and each entry's transitive static imports once. Lazy
// chunks are measured separately when their own entry is selected.
const budgets = {
  AppShell: 215_000,
  HomeScreen: 350_000,
  DeckBuilderScreen: 385_000,
  CompendiumScreen: 385_000,
  GameplayRuntime: 530_000,
  TestingWorkspace: 550_000,
};
for (const [name,maximum] of Object.entries(budgets)) {
  const seen=new Set();
  for(const prefix of ["AppShell","AppProvider",name]){
    const file=js.find(f=>path.basename(f).startsWith(prefix+"-"));
    if(!file)throw Error("Missing "+prefix);
    collect(file,seen);
  }
  const bytes=[...seen].reduce((n,f)=>n+cache.get(f).size,0);
  console.log(bytes<=maximum?"PASS":"FAIL",name,bytes,"/",maximum,"gzip bytes");
  if(bytes>maximum){
    process.exitCode=1;
    for(const file of [...seen].sort((a,b)=>cache.get(b).size-cache.get(a).size).slice(0,12))
      console.log(`  ${cache.get(file).size} gzip bytes: ${file}`);
  }
}
