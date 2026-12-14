import { AI_IDENTITY } from "../../lib/ai-identity";
import { fingerprintedAsset } from "../../lib/assets";

/** The existing Haos Cubbo Character scan, cropped to its illustration.
 * This asset is exclusive to the AI, not part of the player avatar catalogue. */
export function AiOpponentAvatar({className}:{className?:string}){
  return <span className={className} data-ai-avatar={AI_IDENTITY.cardId} data-faction={AI_IDENTITY.faction}
    aria-hidden="true" style={{
      ...(className?{}:{width:24,height:24,marginInline:4}),
      display:"inline-block",verticalAlign:"middle",flexShrink:0,boxSizing:"border-box",
      border:"2px solid var(--bb-haos)",borderRadius:"50%",
      backgroundColor:"var(--bb-panel-inset)",
      backgroundImage:`url("${fingerprintedAsset(AI_IDENTITY.art)}")`,
      backgroundSize:"150% auto",backgroundPosition:"center 28%",backgroundRepeat:"no-repeat",
    }}/>;
}
