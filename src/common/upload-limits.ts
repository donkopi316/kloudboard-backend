const ONE_GB = 1024 * 1024 * 1024;

/**
 * Max multipart upload size for video attachments (and B2 `uploadFile` buffer check).
 * Align with frontend `lib/file-upload.ts` via the same env vars when possible.
 * Default 1GB; capped at 5GB.
 */
export function getMaxUploadBytes(): number {
  const raw =
    process.env.DRIVE_MAX_FILE_SIZE_BYTES ||
    process.env.NEXT_PUBLIC_DRIVE_MAX_FILE_SIZE_BYTES ||
    process.env.MAX_ATTACHMENT_UPLOAD_BYTES;
  if (!raw) return ONE_GB;
  const parsed = parseInt(String(raw), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return ONE_GB;
  return Math.min(parsed, 5 * ONE_GB);
}
