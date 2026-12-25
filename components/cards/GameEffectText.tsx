import {gameSymbolForToken} from "../../lib/reference";
import {OriginalImage} from "../media/OriginalImage";
/** Shared inline rules-text rendering. Unrecognized tokens remain readable. */
export function GameSymbol({token,className}:{token:string;className?:string}){
  const symbol=gameSymbolForToken(token);
  return symbol?<OriginalImage className={className} src={symbol.asset} alt={symbol.name} title={symbol.name} width={18} height={18}/>:<span>{token}</span>;
}
export function GameEffectText({text,symbolClassName}:{text:string;symbolClassName?:string}){
  const normalized=text.replace(/<Fusion>/gi,"[Fusion]").replace(/(^|[.!?]\s+)Victor\s*:/gi,"$1[Victor]:");
  return <>{normalized.split(/(\[[^\]]+\])/g).map((part,i)=>part.startsWith("[")?<GameSymbol key={i} token={part} className={symbolClassName}/>:<span key={i}>{part}</span>)}</>;
}
