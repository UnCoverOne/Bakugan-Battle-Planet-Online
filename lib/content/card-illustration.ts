import { cardArtworkRotation } from "./card-art";
export const BAKUGAN_HEX_WIDTH=240;
export const BAKUGAN_HEX_HEIGHT=209;
export const BAKUGAN_HEX_RATIO=BAKUGAN_HEX_WIDTH/BAKUGAN_HEX_HEIGHT;
export const BAKUGAN_HEX_CLIP="polygon(25% 0,75% 0,100% 50%,75% 100%,25% 100%,0 50%)";
export type IllustrationCrop={width:number;centerX:number;centerY:number};
const STANDARD={width:.81,centerX:.5,centerY:.385};
const BAKUGAN={width:.75,centerX:.5,centerY:.37};
const GEAR={width:.70,centerX:.5,centerY:.385};
const FLIP={width:.35,centerX:.5,centerY:.405};
export function defaultIllustrationCrop(type:string|null|undefined):IllustrationCrop{
  return {...(type==="Character"||type==="Evo"?BAKUGAN:type==="Baku-Gear"?GEAR:cardArtworkRotation(type)===-90?FLIP:STANDARD)};
}
export function validIllustrationCrop(value:unknown):value is IllustrationCrop{
  if(!value||typeof value!=="object")return false;
  const c=value as IllustrationCrop;
  return Number.isFinite(c.width)&&c.width>=.15&&c.width<=1&&Number.isFinite(c.centerX)&&c.centerX>=0&&c.centerX<=1&&Number.isFinite(c.centerY)&&c.centerY>=0&&c.centerY<=1;
}
const clamp=(v:number,min:number,max:number)=>Math.max(min,Math.min(max,v));
/** Coordinates refer to the upright scan; identical math to the crop workbench. */
export function illustrationGeometry(rawWidth:number,rawHeight:number,type:string|null|undefined,crop:IllustrationCrop){
  const sideways=cardArtworkRotation(type)===-90;
  const w=sideways?rawHeight:rawWidth,h=sideways?rawWidth:rawHeight;
  const width=Math.min(w*crop.width,h*BAKUGAN_HEX_RATIO),height=width/BAKUGAN_HEX_RATIO;
  const x=clamp(w*crop.centerX,width/2,w-width/2),y=clamp(h*crop.centerY,height/2,h-height/2);
  return {width,height,x,y,orientedWidth:w,orientedHeight:h,
    imageWidth:rawWidth/width*100,imageHeight:rawHeight/height*100,
    imageLeft:(.5+(w/2-x)/width)*100,imageTop:(.5+(h/2-y)/height)*100};
}
