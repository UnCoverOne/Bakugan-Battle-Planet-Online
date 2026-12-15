/** Presentation-only interpolation; never use these numbers for game rules. */
export const BRAWL_STAT_TWEEN_MS=1000;
export const BRAWL_STAT_MAX_TINT=.4;
export type StatFrame={value:number|null;tint:number};
export function sampleStatTween(from:StatFrame,to:number,progress:number):StatFrame{
  const p=Math.max(0,Math.min(1,progress));
  if(from.value===null||p===1)return {value:to,tint:0};
  const eased=1-Math.pow(1-p,3);
  const wave=Math.sin(Math.PI*Math.pow(p,.65));
  // Signed blend: blue above zero, red below. Retarget from the current tint.
  const direction=Math.sign(to-from.value);
  const tint=from.tint*(1-p)*(1-wave)+direction*BRAWL_STAT_MAX_TINT*wave;
  return {value:Math.round(from.value+(to-from.value)*eased),tint};
}
export function canTweenStat(previous:number|null,next:number|null,previousVersion:number,version:number,adjacent:boolean,reduced:boolean){
  return !reduced&&adjacent&&version===previousVersion+1&&previous!==null&&next!==null&&previous!==next;
}
