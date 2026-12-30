// Generate the editor's presentation schema from the exported engine type declarations.
// This small, deliberately strict parser accepts the model's data-only type grammar.
// Unsupported new syntax fails the build check instead of silently omitting controls.
import {readFileSync,writeFileSync} from "node:fs";
function deriveSchema(sources){
  const aliases={};
  const sourceFor=name=>{
    const re=new RegExp("\\bexport type "+name+"\\s*=\\s*");
    for(const source of sources){const match=re.exec(source);if(match)return source.slice(match.index+match[0].length);}
    throw Error("Missing model alias: "+name);
  };
  function parse(name){
    const src=sourceFor(name);
    let at=0,peeked;
    const token=()=>{
      if(peeked!==undefined){const t=peeked;peeked=undefined;return t;}
      while(at<src.length){
        const skip=/\s+|\/\*[\s\S]*?\*\/|\/\/[^\n]*/y;skip.lastIndex=at;
        const m=skip.exec(src);if(m){at=skip.lastIndex;continue;}
        const re=/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[A-Za-z_$][\w$]*|-?\d+(?:\.\d+)?|[{}\[\]()<>,;:?|=]/y;re.lastIndex=at;
        const t=re.exec(src);if(!t)throw Error(name+" unsupported syntax near "+src.slice(at,at+65));at=re.lastIndex;return t[0];
      }return "";
    };
    const peek=()=>peeked??(peeked=token());
    const expect=t=>{const x=token();if(x!==t)throw Error(name+" expected "+t+", got "+x+" near "+src.slice(at,at+45));};
    const lit=t=>({kind:"literal",value:t.startsWith('"')?JSON.parse(t):t.startsWith("'")?t.slice(1,-1):t==="true"?true:t==="false"?false:t==="null"?null:Number(t)});
    function union(){
      if(peek()==="|")token();
      const items=[primary()];while(peek()==="|"){token();items.push(primary());}
      return items.length===1?items[0]:{kind:"union",items};
    }
    function primary(){
      let t=token(),node;
      if(t==="{"){
        const fields=[];while(peek()!=="}"){const key=token();let optional=false;if(peek()==="?"){token();optional=true;}expect(":");const schema=union();fields.push({name:key,optional,schema});if(peek()===";"||peek()===",")token();else if(peek()!=="}")throw Error(name+" expected field separator: "+peek());}
        expect("}");node={kind:"object",fields};
      }else if(t==="("){node=union();expect(")");}
      else if(t==="Array"||t==="ReadonlyArray"){expect("<");node={kind:"array",item:union()};expect(">");}
      else if(t==="Record"){expect("<");expect("string");expect(",");node={kind:"record",item:union()};expect(">");}
      else if(t==="Exclude"){expect("<");expect("EvaluationMoment");expect(",");expect('"continuous"');expect(">");node={kind:"union",items:["announce","pay","resolve","event"].map(value=>({kind:"literal",value}))};}
      else if(t==="keyof"){expect("CardChoices");node={kind:"ref",name:"CardChoiceId"};}
      else if(["string","number","boolean","unknown"].includes(t)){node={kind:t};}
      else if(t.startsWith('"')||t.startsWith("'")||/^-?\d/.test(t)||["true","false","null"].includes(t)){node=lit(t);}
      else if(/^[A-Za-z_$]/.test(t)){node={kind:"ref",name:t};}
      else throw Error(name+" unsupported type token "+t);
      while(peek()==="["){
        token();
        if(peek()==="]"){token();node={kind:"array",item:node};}
        else {const member=token();expect("]");if(node.kind!=="ref"||node.name!=="ProposedEvent"||member!=='"kind"')throw Error(name+" unsupported indexed access");node={kind:"ref",name:"ProposedEventKind"};}
      }
      return node;
    }
    const result=union();expect(";");return result;
  }
  function visit(name){
    if(Object.hasOwn(aliases,name))return;
    if(name==="RulesCardId"){aliases[name]={kind:"string",pattern:"^(?:bb|br|aa|av|ff|sv|ps1|cp|di|ex|sg)-[0-9][a-z0-9-]*$"};return;}
    if(name==="CardChoiceId"){aliases[name]={kind:"union",items:parse("CardChoices").fields.map(f=>({kind:"literal",value:f.name}))};return;}
    if(name==="ProposedEventKind"){aliases[name]=parse("ProposedEvent").fields.find(f=>f.name==="kind").schema;return;}
    const schema=parse(name);aliases[name]=schema;
    const walk=s=>{if(s.kind==="ref")visit(s.name);else if(s.kind==="object")s.fields.forEach(f=>walk(f.schema));else if(s.kind==="union")s.items.forEach(walk);else if(s.item)walk(s.item);};
    walk(schema);
  }
  for(const name of ["CardPlayDefinition","AbilityDefinition","RuleProvenance"])visit(name);
  return Object.fromEntries(Object.entries(aliases).sort(([a],[b])=>a.localeCompare(b)));
}
const paths=["lib/rules/model.ts","lib/rules/values.ts","lib/rules/primitives.ts","lib/game.ts"];
const schema=deriveSchema(paths.map(path=>readFileSync(new URL("../"+path,import.meta.url),"utf8")));
const target=new URL("../lib/content/rule-authoring-schema.generated.json",import.meta.url);
const output=JSON.stringify(schema)+"\n";
if(process.argv.includes("--check")){
  if(readFileSync(target,"utf8")!==output)throw Error("Rule authoring schema is stale. Run node scripts/generate-rule-authoring-schema.mjs.");
}else writeFileSync(target,output);
