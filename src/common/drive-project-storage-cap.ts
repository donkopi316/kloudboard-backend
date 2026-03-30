const TEN_GB = 10 * 1024 * 1024 * 1024;

/**
 * Hard cap on total `drive_files` bytes per project (upload enforcement).
 * Set `DRIVE_PROJECT_STORAGE_LIMIT_BYTES` to override (bytes).
 */
export function getDriveProjectStorageCapBytes(): number {
  const raw = process.env.DRIVE_PROJECT_STORAGE_LIMIT_BYTES;
  if (!raw) return TEN_GB;
  const parsed = parseInt(String(raw), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return TEN_GB;
  return parsed;
}
