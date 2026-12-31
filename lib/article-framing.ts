/** Persistent, non-destructive article image framing. Positions refer to the
 * available overflow (0 = left/top, 100 = right/bottom), at every aspect ratio. */
export type CoverFraming = { x: number; y: number; zoom: number };
export type ArticleFraming = {
  bannerPosition?: number;
  bannerPositionX?: number;
  bannerZoom?: number;
  thumbnailFraming?: CoverFraming;
};
export const DEFAULT_FRAMING: CoverFraming = {x:50,y:50,zoom:100};
export const clamp = (value:number,min:number,max:number) => Math.max(min,Math.min(max,value));
export function optionalFramingNumber(value:unknown,min:number,max:number):number|undefined {
  return typeof value==="number"&&Number.isFinite(value)?clamp(value,min,max):undefined;
}
export function normalizeThumbnailFraming(value:unknown):CoverFraming|undefined {
  if(!value||typeof value!=="object")return undefined;
  const {x,y,zoom}=value as Partial<CoverFraming>;
  const nx=optionalFramingNumber(x,0,100),ny=optionalFramingNumber(y,0,100),nz=optionalFramingNumber(zoom,100,250);
  return nx===undefined||ny===undefined||nz===undefined?undefined:{x:nx,y:ny,zoom:nz};
}
export function coverFraming(article:ArticleFraming, target:"banner"|"thumbnail"="banner"):CoverFraming {
  if(target==="thumbnail"&&article.thumbnailFraming)return article.thumbnailFraming;
  return {x:article.bannerPositionX??50,y:article.bannerPosition??50,zoom:article.bannerZoom??100};
}
export function framingVariables(framing:CoverFraming) {
  return {"--frame-x":framing.x+"%","--frame-y":framing.y+"%","--frame-zoom":framing.zoom+"%"};
}
export type Size = {width:number;height:number};
/** Mathematical equivalent of the published CSS cover + zoom + overflow position. */
export function coverGeometry(image:Size,frame:Size,framing:CoverFraming) {
  const scale=Math.max(frame.width/image.width,frame.height/image.height)*framing.zoom/100;
  const width=image.width*scale,height=image.height*scale;
  const overflowX=Math.max(0,width-frame.width),overflowY=Math.max(0,height-frame.height);
  return {width,height,left:-overflowX*framing.x/100,top:-overflowY*framing.y/100,overflowX,overflowY};
}
