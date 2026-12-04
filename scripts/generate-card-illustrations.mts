/** Produce upright, unmasked compact illustration assets before the site build. */
import {mkdir,readdir,unlink,access} from "node:fs/promises";
import {join,resolve} from "node:path";
import sharp from "sharp";
import {CONTROLLED_CATALOGUE} from "../lib/content/catalogue";
import {cardArtworkRotation} from "../lib/content/card-art";
import {defaultIllustrationCrop,illustrationGeometry,BAKUGAN_HEX_WIDTH,BAKUGAN_HEX_HEIGHT} from "../lib/content/card-illustration";
const root=resolve(process.cwd(),"public"),out=join(root,"assets/cards/illustration");
await mkdir(out,{recursive:true});
const cards=CONTROLLED_CATALOGUE.filter(c=>c.hasProvidedScan&&c.art.startsWith("/assets/cards/"));
const expected=new Set(cards.map(c=>c.id+".webp"));
for(const name of await readdir(out))if(name.endsWith(".webp")&&!expected.has(name))await unlink(join(out,name));
let count=0;const failures:string[]=[];
for(let offset=0;offset<cards.length;offset+=8)await Promise.all(cards.slice(offset,offset+8).map(async card=>{
  const output=join(out,card.id+".webp");
  try{
    const source=join(root,card.art.replace(/^\//,""));
    await access(source);
    const raw=await sharp(source).metadata();
    if(!raw.width||!raw.height)throw Error("Missing source dimensions");
    const g=illustrationGeometry(raw.width,raw.height,card.type,defaultIllustrationCrop(card.type));
    const rotated=await sharp(source).rotate(cardArtworkRotation(card.type)).toBuffer();
    const width=Math.max(1,Math.min(g.orientedWidth,Math.round(g.width))),height=Math.max(1,Math.min(g.orientedHeight,Math.round(g.height)));
    await sharp(rotated).extract({left:Math.max(0,Math.min(g.orientedWidth-width,Math.round(g.x-width/2))),top:Math.max(0,Math.min(g.orientedHeight-height,Math.round(g.y-height/2))),width,height}).resize(BAKUGAN_HEX_WIDTH,BAKUGAN_HEX_HEIGHT,{fit:"fill"}).webp({quality:82}).toFile(output);
    count++;
  }catch(error){await unlink(output).catch(()=>{});failures.push(card.id+": "+String(error));}
}));
console.log(`Generated ${count}/${cards.length} card illustrations.`);
if(failures.length)console.warn(failures.join("\n"));
if(cards.length&&!count)throw Error("No card illustrations were generated.");
