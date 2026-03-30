import { MAX_SINGLE_PART_OBJECT_BYTES } from './max-single-part-upload';

/**
 * Max size for in-memory uploads (multer, B2 `uploadFile` buffer check).
 * Align with frontend `lib/drive-upload-limits.ts` / `lib/file-upload.ts` via the same env vars.
 * Default matches single-part S3 limit (5 GiB); override with DRIVE_MAX_FILE_SIZE_BYTES.
 */
export function getMaxUploadBytes(): number {
  const raw =
    process.env.DRIVE_MAX_FILE_SIZE_BYTES ||
    process.env.NEXT_PUBLIC_DRIVE_MAX_FILE_SIZE_BYTES ||
    process.env.MAX_ATTACHMENT_UPLOAD_BYTES;
  if (!raw) return MAX_SINGLE_PART_OBJECT_BYTES;
  const parsed = parseInt(String(raw), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return MAX_SINGLE_PART_OBJECT_BYTES;
  return Math.min(parsed, MAX_SINGLE_PART_OBJECT_BYTES);
}
