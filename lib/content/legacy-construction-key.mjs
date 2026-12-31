/** Historical text keys are used only for saved-data compatibility. Keep this
 * shared by the runtime and registry generator so neither can drift. */

/** @param {string} value */
export function normalizeText(value){return value.normalize("NFKC").toLowerCase().replace(/[’‘]/g,"'").replace(/\s+/g," ").trim();}
/** @param {string} value */
export function canonicalConstructionName(value){const normalized=normalizeText(value);return normalized==="might of cyndeous"?"might of cyndeus":normalized;}
/** @param {{name?:string,displayName?:string,effect?:string}} card */
export function legacyConstructionIdentity(card){return canonicalConstructionName(card.name||card.displayName||"")+"\u001f"+normalizeText(card.effect||"");}
