declare const __BBP_BUILD_ID__: string;

export const BUILD_ID = typeof __BBP_BUILD_ID__ === "string"
  ? __BBP_BUILD_ID__
  : "development";

declare const __BBP_COMPATIBILITY_ID__: string;
export const COMPATIBILITY_ID = typeof __BBP_COMPATIBILITY_ID__ === "string"
  ? __BBP_COMPATIBILITY_ID__
  : "development";
