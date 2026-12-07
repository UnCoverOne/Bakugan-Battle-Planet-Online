import {cellPosition,hexVertices,matrixFit,GRID_CENTER_X,GRID_CENTER_Y} from "./hideMatrixGeometry";

/** Single code-level configuration for automatic placement framing.
 * Magnification is relative to the FULL matrix fitted into the expanded
 * placement region. Safety takes precedence over the configured lower bound. */
export const CORE_PLACEMENT_CAMERA={minimumScale:1,maximumScale:1.2,edgePaddingPx:4,deadband:.025} as const;
export type PlacementCameraConfig={minimumScale:number;maximumScale:number;edgePaddingPx:number;deadband:number};
export type PlacementCameraInput={width:number;height:number;cells:readonly string[];opposite?:boolean;previous?:number};
export function placementCameraBounds(input:PlacementCameraInput,config:PlacementCameraConfig=CORE_PLACEMENT_CAMERA){
  const {width,height,cells,opposite=false}=input;
  if(!Number.isFinite(width)||!Number.isFinite(height)||width<=0||height<=0)return {safe:1,coverage:1};
  const fit=matrixFit(width,height).scale;
  if(!Number.isFinite(fit)||fit<=0)return {safe:1,coverage:1};
  let x=0,y=0;
  for(const id of new Set(cells)){
    const point=cellPosition(id,opposite);if(!point)continue;
    for(const vertex of hexVertices(point.x,point.y)){
      x=Math.max(x,Math.abs(vertex.x-GRID_CENTER_X));y=Math.max(y,Math.abs(vertex.y-GRID_CENTER_Y));
    }
  }
  const max=Number.isFinite(config.maximumScale)?Math.max(1,config.maximumScale):1;
  const pad=Math.max(0,Number.isFinite(config.edgePaddingPx)?config.edgePaddingPx:0);
  const limit=Math.min(x?Math.max(0,width/2-pad)/(x*fit):max,y?Math.max(0,height/2-pad)/(y*fit):max);
  return {safe:Math.max(1,Math.min(max,limit)),coverage:Math.min(1,Math.max(x*fit*2/width,y*fit*2/height))};
}
export function placementCameraScale(input:PlacementCameraInput,config:PlacementCameraConfig=CORE_PLACEMENT_CAMERA){
  const {safe,coverage}=placementCameraBounds(input,config);
  const max=Number.isFinite(config.maximumScale)?Math.max(1,config.maximumScale):1;
  const min=Number.isFinite(config.minimumScale)?Math.max(1,Math.min(max,config.minimumScale)):1;
  const preferred=Math.min(safe,min+(max-min)*(1-coverage));
  const previous=input.previous;
  return previous!=null&&previous>=1&&previous<=safe&&Math.abs(previous-preferred)<Math.max(0,config.deadband)?previous:preferred;
}
/** SVG-space hit testing uses the real six-sided polygon, including corners,
 * never an approximate rectangular hit area or a nearest illegal cell. */
export function placementCellAtPoint(point:{x:number;y:number},cells:readonly string[],opposite=false):string{
  let nearest="",distance=Infinity;
  for(const cell of cells){
    const center=cellPosition(cell,opposite);if(!center)continue;
    const vertices=hexVertices(center.x,center.y);
    const inside=vertices.every((a,index)=>{
      const b=vertices[(index+1)%vertices.length];
      return (b.x-a.x)*(point.y-a.y)-(b.y-a.y)*(point.x-a.x)>=-1e-6;
    });
    const d=(point.x-center.x)**2+(point.y-center.y)**2;
    if(inside&&d<distance){nearest=cell;distance=d;}
  }
  return nearest;
}
