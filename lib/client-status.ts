export function hasClientVersionMismatch(
  clientBuildId: string,
  serverBuildId: string,
) {
  return Boolean(
    clientBuildId &&
      serverBuildId &&
      clientBuildId !== "development" &&
      serverBuildId !== "development" &&
      clientBuildId !== serverBuildId,
  );
}

/** Old servers (including rollback before the initial rollout) are compared
 * by build identity. Never interpret a missing compatibility ID as compatible
 * with a different build. */
export function hasClientCompatibilityMismatch(
  clientCompatibilityId: string,
  server: { buildId?: unknown; compatibilityId?: unknown },
) {
  const serverCompatibilityId = typeof server.compatibilityId === "string" && server.compatibilityId
    ? server.compatibilityId
    : typeof server.buildId === "string" ? server.buildId : "";
  return hasClientVersionMismatch(clientCompatibilityId, serverCompatibilityId);
}
