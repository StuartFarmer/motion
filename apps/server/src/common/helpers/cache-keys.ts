export const CacheKey = {
  LICENSE_VALID: (workspaceId: string) => `license:valid:${workspaceId}`,
  SIEM_LICENSED: (workspaceId: string) => `siem:licensed:${workspaceId}`,
  LATEST_VERSION: 'version:latest',
};

export const LATEST_VERSION_CACHE_TTL_MS = 60 * 60_000;
