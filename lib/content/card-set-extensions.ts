// Shared printed-text mechanic inference for review tools. The runtime reads the canonical tags from content/cards instead of normalizing legacy tuples.
export function mechanicsFor(effect: string) {
  const mechanics = new Set<string>();
  const checks: Array<[RegExp, string]> = [
    [/[+-]\d+\s*\[B\]/i, "B-Power"],
    [/[+-]\d+\s*\[Damage(?: (?:Rating|Power))?\]/i, "Damage"],
    [/\[FrostStrike\]/i, "FrostStrike"],
    [/\[ShadowStrike\]/i, "ShadowStrike"],
    [/\[DoubleStrike\]/i, "DoubleStrike"],
    [/\[Stop\]/i, "Stop"],
    [/\bReroll\b/i, "Reroll"],
    [/\bDraw\b/i, "Draw"],
    [/\bdiscard\b/i, "Discard"],
    [/\bEnergize\b|\bEnergy cards?\b/i, "Energy"],
    [/\bBakuCore\b|\[(?:FT|FF|SD|MS|HE)\]/i, "BakuCore"],
    [/\bNegate\b/i, "Negate"],
    [/\bCopy\b/i, "Copy"],
    [/\bsearch your deck\b/i, "Search"],
    [/\bVictor\b/i, "Victor"],
    [/\bFury\b/i, "Fury"],
    [/\bFlow\b/i, "Flow"],
    [/\bTurbo\b/i, "Turbo"],
    [/\bDomination\b/i, "Domination"],
    [/\bSacrifice\b/i, "Sacrifice"],
    [/\bAurelus Power\b/i, "Aurelus Power"],
    [/\bBattle Mastery\b/i, "Battle Mastery"],
    [/\bUnderdog\b/i, "Underdog"],
    [/\bBoost\b/i, "Boost"],
    [/\bSync\b/i, "Sync"],
    [/\bTrifecta\b/i, "Trifecta"],
    [/\bRapid Fire\b/i, "Rapid Fire"],
    [/\bEmpower\b/i, "Empower"],
    [/\bScan\b/i,"Scan"],[/\bScrounge\b/i,"Scrounge"],[/\bInspire\b/i,"Inspire"],[/\bStoke\b/i,"Stoke"],
    [/\bBaku-Gear\b/i, "Baku-Gear"],
    [/<Fusion>|\bFusion\b/i, "Fusion"],
    [/\bInstabrawl\b/i, "Instabrawl"],
    [/\bwin the game\b/i, "Alternate Win"],
    [/\bWhen\b|\bAt the end\b/i, "Triggered"],
    [/\bYour Bakugan\b|\bOpposing Bakugan\b|\bTreat all\b/i, "Static"],
  ];
  for (const [pattern, mechanic] of checks) if (pattern.test(effect)) mechanics.add(mechanic);
  return [...mechanics];
}

