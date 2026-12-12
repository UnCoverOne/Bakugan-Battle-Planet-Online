import type {CoreType} from "./game";

// The authoring schema reads CoreType as a literal union. This table must
// cover every member and cannot introduce values outside that union.
const coreTypes = {
  Fist: true,
  "Flaming Fist": true,
  Shield: true,
  "Magic Shield": true,
  Helix: true,
} satisfies Record<CoreType, true>;

export const CORE_TYPES = Object.keys(coreTypes) as readonly CoreType[];
