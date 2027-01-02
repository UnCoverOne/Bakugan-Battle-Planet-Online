import { BATTLE_PLANET_PHYSICAL_SIMULATION_PROFILE as profile } from "./rules/physical-simulation";
import { DEFAULT_DROP_ACCURACY, DEFAULT_DROP_DOUBLE_CORE_CHANCE } from "./combatants";

export type MechanicsIllustration = { file: string; width: number; height: number; alt: string };
export type MechanicsTopic = {
  id: string;
  title: string;
  paragraphs: readonly string[];
  table?: readonly { outcome: string; weight: number }[];
  illustrations?: readonly MechanicsIllustration[];
  schematic?: "deviation" | "contested";
};
export type MechanicsChapter = { id: string; title: string; topics: readonly MechanicsTopic[] };
const period = profile.rotation.openPeriodCoreLengths;
const rotationLength = period === 3 ? "three" : String(period);
const miss = profile.missWeights;
const direction = profile.doubleCore;
export const MECHANICS_INTRO = "Bakugan Battle Planet Online simulates the physical mechanics of rolling Bakugan and dropping Geogan. This section explains the rules specific to the digital adaptation.";

export const MECHANICS_CHAPTERS: readonly MechanicsChapter[] = [
  { id: "mechanics-rolling", title: "Rolling", topics: [
    { id: "mechanics-target-selection", title: "Target Selection", paragraphs: [
      "Each player privately selects an available BakuCore in the Hide Matrix. Once both players confirm their rolls, the simulation resolves them simultaneously.",
    ]},
    { id: "mechanics-roll-accuracy", title: "Roll Accuracy", paragraphs: [
      "Every Bakugan has an individual Roll Accuracy value. This determines the likelihood of its roll following the intended path.",
      "A successful accuracy check does not guarantee collection of the intended BakuCore, and a failed check does not necessarily mean the Bakugan remains closed.",
    ]},
    { id: "mechanics-magnet-rotation", title: "Magnet Rotation", paragraphs: [
      `A Bakugan completes a simulated rotation every ${rotationLength} BakuCore lengths.`,
      "If an available BakuCore along the rolling path coincides with this rotation interval, the Bakugan can open on that BakuCore instead of its intended target.",
      "This makes the arrangement of the Hide Matrix strategically significant.",
    ], illustrations: [
      { file: "magnet-rotation-side.png", width: 1800, height: 540, alt: `Side view of the magnet completing a full rotation over ${period} BakuCore lengths.` },
      { file: "magnet-rotation.png", width: 1800, height: 540, alt: `Overhead view of an intercepted rolling path, ${period} BakuCore lengths before the intended target.` },
    ]},
    { id: "mechanics-roll-deviation", title: "Roll Deviation", paragraphs: [
      "When a Bakugan fails its accuracy check, one of the following outcomes occurs:",
      "Undershooting and overshooting collect an eligible BakuCore before or beyond the intended target. Left and right deviations collect an eligible adjacent BakuCore.",
      "Unavailable outcomes are excluded and the remaining weights are redistributed proportionally.",
    ], table: [
      { outcome: "Remains closed", weight: miss.closed },
      { outcome: "Opens without a BakuCore", weight: miss.openNoCore },
      { outcome: "Undershoot", weight: miss.undershoot },
      { outcome: "Overshoot", weight: miss.overshoot },
      { outcome: "Left deviation", weight: miss.skewLeft },
      { outcome: "Right deviation", weight: miss.skewRight },
    ], schematic: "deviation" },
    { id: "mechanics-double-core-chance", title: "Double Core Chance", paragraphs: [
      "When a Bakugan collects a BakuCore, its Double Core Chance determines whether it may collect a second, adjacent BakuCore.",
      "Unavailable directions are excluded and the remaining weights are redistributed proportionally.",
      "If no adjacent BakuCore is available, only one BakuCore is collected.",
    ], illustrations: [
      { file: "double-core-chance.png", width: 1800, height: 738,
        alt: `A primary BakuCore with six adjacent positions relative to upward rolling direction: before ${direction.beforeWeight}%, beyond ${direction.afterWeight}%, and beside ${direction.sideWeight}% combined.` },
    ]},
    { id: "mechanics-contested-bakucores", title: "Contested BakuCores", paragraphs: [
      "When both Bakugan attempt to collect the same primary BakuCore, the better normalized accuracy result wins the pickup. The other Bakugan opens without a BakuCore.",
      "Primary pickups always take precedence over secondary pickups. Contested secondary pickups are resolved using the normalized accuracy results.",
    ], schematic: "contested" },
    { id: "mechanics-repeated-rolls", title: "Repeated Rolls", paragraphs: [
      "If both Bakugan remain closed, their rolls automatically repeat using the same targets until at least one Bakugan opens.",
    ]},
    { id: "mechanics-rerolls", title: "Rerolls", paragraphs: [
      "A Bakugan that Rerolls retracts, returns its held BakuCores and selects a new target. The usual rolling mechanics apply.",
      "If both opposing combatants are closed following a Reroll, the normal Rolling Step is repeated after the relevant effects resolve.",
    ]},
  ]},
  { id: "mechanics-geogan", title: "Geogan", topics: [
    { id: "mechanics-drop-accuracy", title: "Drop Accuracy", paragraphs: [
      "Geogan are dropped directly onto their selected BakuCore and are not subject to magnet rotation, interception or roll deviation.",
      `Their standard Drop Accuracy is ${DEFAULT_DROP_ACCURACY}%.`,
      "A failed drop causes the Geogan to leave the battlefield and be discarded.",
    ], illustrations: [
      { file: "geogan-drop.png", width: 1800, height: 540, alt: "Side view of a Geogan dropping vertically onto its selected BakuCore." },
    ]},
    { id: "mechanics-geogan-double-core-chance", title: "Double Core Chance", paragraphs: [
      `Geogan have a standard Double Core Chance of ${DEFAULT_DROP_DOUBLE_CORE_CHANCE}%.`,
      "Following a successful drop, an additional adjacent BakuCore may be collected using the same directional weights as Bakugan.",
    ]},
    { id: "mechanics-geogan-rerolls", title: "Rerolls", paragraphs: [
      "When a Geogan Rerolls, it returns its held BakuCores and performs a new drop using its Drop Accuracy and Double Core Chance.",
    ]},
  ]},
];

export function selectMechanics(query = "", anchor = ""): MechanicsChapter[] {
  const needle = query.trim().toLowerCase();
  return MECHANICS_CHAPTERS.flatMap(chapter => {
    const all = !needle || chapter.id === anchor || chapter.title.toLowerCase().includes(needle);
    const topics = chapter.topics.filter(topic => all || topic.id === anchor ||
      [topic.title, ...topic.paragraphs, ...(topic.table ?? []).map(row => `${row.outcome} ${row.weight}%`),
        ...(topic.illustrations ?? []).map(illustration => illustration.alt)].join(" ").toLowerCase().includes(needle));
    return topics.length ? [{ ...chapter, topics }] : [];
  });
}
