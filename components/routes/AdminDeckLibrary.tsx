"use client";
import Link from "next/link";
import {useEffect,useState} from "react";
import {useSearchParams} from "next/navigation";
import {validateDeck,type DeckRecord} from "../../lib/data";
import {useAppFields} from "../application/AppProvider";
import {useConfirmation} from "../application/ConfirmationProvider";
import {ActionButton} from "../design-system/primitives";
import {DeckPreview} from "./DeckGalleryCard";
import {DeckToolbar,DeckLibraryEmpty,type DeckFormatFilter,type LibraryView} from "./DeckLibraryPresentation";
import {useCompetitiveRules} from "./DeckRouteShared";
import library from "./DeckLibrary.module.css";
import styles from "./AdminScreen.module.css";

type Item={id:string;deck:DeckRecord;enabled:boolean;updatedAt:number};
export function AdminDeckLibrary(){
  const params=useSearchParams();
  const kind=params.get("kind")==="ai"?"ai":"default";
  const label=kind==="ai"?"AI":"Default";
  const {notify}=useAppFields(["notify"]);
  const confirm=useConfirmation();
  const rules=useCompetitiveRules();
  const [items,setItems]=useState<Item[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(""),[refresh,setRefresh]=useState(0),[busy,setBusy]=useState(false);
  const [query,setQuery]=useState(""),[faction,setFaction]=useState("All"),[legality,setLegality]=useState("All"),[format,setFormat]=useState<DeckFormatFilter>("all"),[availability,setAvailability]=useState("All"),[sort,setSort]=useState("Name"),[view,setView]=useState<LibraryView>("grid");
  useEffect(()=>{
    const controller=new AbortController();setLoading(true);setError("");setItems([]);
    fetch("/api/admin?section="+kind+"-decks",{cache:"no-store",signal:controller.signal}).then(async res=>{const data=await res.json() as {decks:Item[];error?:string};if(!res.ok)throw Error(data.error??"Decks unavailable.");if(!controller.signal.aborted)setItems(data.decks);}).catch(e=>{if(!controller.signal.aborted)setError(String(e.message??e));}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return()=>controller.abort();
  },[kind,refresh]);
  const mutate=async(action:string,item:Item,extra:Record<string,unknown>={})=>{
    if(busy)return;setBusy(true);
    try{const response=await fetch("/api/admin",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action,id:item.id,...extra})});const data=await response.json() as {error?:string};if(!response.ok)throw Error(data.error??"Deck action failed.");notify("Deck library updated.");setRefresh(n=>n+1);}
    catch(e){notify(e instanceof Error?e.message:"Deck action failed.");}finally{setBusy(false);}
  };
  const returnTo="/admin?tab=decks&kind="+kind;
  const builder=(id:string)=>"/builder/"+encodeURIComponent("admin-"+kind+":"+id)+"?returnTo="+encodeURIComponent(returnTo);
  const valid=(item:Item)=>!rules.loading&&!rules.error&&validateDeck(item.deck,rules.restrictions,rules.deckSize,rules.copyLimit).isLegal;
  const shown=items.filter(item=>{
    const d=item.deck,legal=valid(item);
    return (!query||[d.name,d.description,d.factions.join(" ")].join(" ").toLowerCase().includes(query.toLowerCase()))&&(faction==="All"||d.factions.includes(faction))&&(legality==="All"||(legality==="Legal"?legal:!legal))&&(format==="all"||(d.format??"standard")===format)&&(availability==="All"||item.enabled===(availability==="Enabled"));
  }).sort((a,b)=>sort==="Name"?a.deck.name.localeCompare(b.deck.name):b.updatedAt-a.updatedAt);
  return <section className={styles.section}>
    <header className={library.topbar}><nav className={library.tabs} aria-label="Managed deck libraries">
      <Link className={library.tab} href="/admin?tab=decks&kind=default" aria-current={kind==="default"?"page":undefined}>Default Decks</Link>
      <Link className={library.tab} href="/admin?tab=decks&kind=ai" aria-current={kind==="ai"?"page":undefined}>AI Decks</Link>
    </nav><Link className="bb-button bb-button--blue" href={builder("new")}>+ New Deck</Link></header>
    <DeckToolbar query={query} setQuery={setQuery} faction={faction} setFaction={setFaction} legality={legality} setLegality={setLegality} formatFilter={format} setFormatFilter={setFormat} sort={sort} setSort={setSort} view={view} setView={setView} sortOptions={["Name","Updated"]} availability={availability} setAvailability={setAvailability}/>
    {loading?<p role="status">Loading {label} Decks…</p>:error?<p role="alert">{error}</p>:<>
      <p>{shown.length} of {items.length} decks</p>
      <div className={library.grid+" "+(view==="list"?library.gridList:"")}>
      {shown.map(item=><article key={item.id} className={library.card}>
        <Link className={styles.systemDeckPreview} href={builder(item.id)}><DeckPreview deck={item.deck}/></Link>
        <div className={styles.systemDeckMeta}><h3>{item.deck.name}</h3><p>{item.deck.factions.join(" · ")} · {item.deck.format??"standard"}</p><small>{item.enabled?"Enabled":"Disabled"} · {rules.loading?"Checking legality":rules.error?"Legality unavailable":valid(item)?"Legal":"Invalid"}</small></div>
        <div className={library.cardFooter}><Link className="bb-button" href={builder(item.id)}>Edit Deck</Link>
          <details className={styles.deckMenu}><summary className="bb-button" aria-label="Deck actions">Actions</summary><div>
            <ActionButton tone="secondary" disabled={busy||(!item.enabled&&!valid(item))} onClick={()=>void mutate(kind+"-toggle",item,{enabled:!item.enabled})}>{item.enabled?"Disable":"Enable"}</ActionButton>
            <ActionButton tone="secondary" disabled={busy||!valid(item)} onClick={()=>void mutate(kind+"-add",item,{deck:{...item.deck,name:item.deck.name+" (Copy)"},enabled:false})}>Duplicate</ActionButton>
            <ActionButton tone="secondary" disabled={busy||!valid(item)} onClick={()=>void mutate((kind==="ai"?"default":"ai")+"-add",item,{deck:item.deck,enabled:false})}>Copy to {kind==="ai"?"Default":"AI"} Decks</ActionButton>
            <ActionButton tone="danger" disabled={busy} onClick={async()=>{if(await confirm({title:"Delete deck",objectName:item.deck.name,consequence:"Remove this managed deck? Personal copies are unaffected.",confirmLabel:"Delete"}))void mutate(kind+"-delete",item)}}>Delete</ActionButton>
          </div></details>
        </div>
      </article>)}
      </div>
      {!shown.length&&<DeckLibraryEmpty title="No matching decks" message="Create a managed deck or change the search and filters."/>}
    </>}
  </section>;
}
