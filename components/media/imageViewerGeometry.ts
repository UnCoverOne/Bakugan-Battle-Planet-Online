/** Viewer scale is relative to the original image, not its fitted preview. */
export type Size={width:number;height:number};
export type Point={x:number;y:number};
export type ImageView=Point&{scale:number};
const clamp=(value:number,min:number,max:number)=>Math.max(min,Math.min(max,value));
export const fitScale=(image:Size,viewport:Size)=>image.width>0&&image.height>0&&viewport.width>0&&viewport.height>0
  ?Math.min(1,viewport.width/image.width,viewport.height/image.height):1;
export const MAX_IMAGE_ZOOM=4;
export function constrainView(view:ImageView,image:Size,viewport:Size):ImageView{
  const scale=clamp(view.scale,fitScale(image,viewport),MAX_IMAGE_ZOOM);
  const x=Math.max(0,(image.width*scale-viewport.width)/2),y=Math.max(0,(image.height*scale-viewport.height)/2);
  return {scale,x:x?clamp(view.x,-x,x):0,y:y?clamp(view.y,-y,y):0};
}
export function zoomImage(view:ImageView,scale:number,anchor:Point,image:Size,viewport:Size):ImageView{
  const next=clamp(scale,fitScale(image,viewport),MAX_IMAGE_ZOOM),ratio=next/view.scale;
  return constrainView({scale:next,x:anchor.x+(view.x-anchor.x)*ratio,y:anchor.y+(view.y-anchor.y)*ratio},image,viewport);
}
export function swipeDirection(from:Point,to:Point){
  const dx=to.x-from.x,dy=to.y-from.y;
  return Math.abs(dx)>=48&&Math.abs(dx)>Math.abs(dy)*1.3?(dx<0?1:-1):0;
}
