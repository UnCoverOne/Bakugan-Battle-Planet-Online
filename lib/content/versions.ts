import release from "../../release.json";

export const APPLICATION_VERSION = release.version;
export const APPLICATION_RELEASE_TYPE = release.type;
export const GAME_ENGINE_VERSION = "6.0.0" as const;
export const RULES_PROFILE_VERSION = "battle-planet-rules-v6" as const;
export const CARD_CATALOGUE_VERSION = "battle-planet-cards-v4-armored-alliance" as const;
export const PHYSICAL_SIMULATION_VERSION = "physical-simulation-v2" as const;
export const DIGITAL_ADAPTATION_VERSION = PHYSICAL_SIMULATION_VERSION;
export const CONTENT_SCHEMA_VERSION = 3 as const;

export type GameVersionProfile = {
  applicationVersion: string;
  engineVersion: string;
  rulesVersion: string;
  cardCatalogueVersion: string;
  digitalAdaptationVersion: string;
  contentSchemaVersion: number;
};

export const CURRENT_GAME_VERSION_PROFILE: GameVersionProfile = Object.freeze({
  applicationVersion: APPLICATION_VERSION,
  engineVersion: GAME_ENGINE_VERSION,
  rulesVersion: RULES_PROFILE_VERSION,
  cardCatalogueVersion: CARD_CATALOGUE_VERSION,
  digitalAdaptationVersion: DIGITAL_ADAPTATION_VERSION,
  contentSchemaVersion: CONTENT_SCHEMA_VERSION,
});
