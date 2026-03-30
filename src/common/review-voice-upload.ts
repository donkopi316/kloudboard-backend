import { BadRequestException } from '@nestjs/common';
import { B2Service, B2_BUCKETS } from '../storage/b2.service';

const ALLOWED_AUDIO_BASE = new Set([
  'audio/webm',
  'audio/mp4',
  'audio/mpeg',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
]);

export function normalizeReviewVoiceMimeType(raw: string | undefined): string {
  if (!raw || typeof raw !== 'string') {
    throw new BadRequestException('Invalid audio type');
  }
  const base = raw.split(';')[0].trim().toLowerCase();
  if (!ALLOWED_AUDIO_BASE.has(base)) {
    throw new BadRequestException('Audio type not allowed');
  }
  return base;
}

export function fileExtensionForAudioMime(mime: string): string {
  switch (mime) {
    case 'audio/webm':
      return 'webm';
    case 'audio/mp4':
      return 'm4a';
    case 'audio/mpeg':
      return 'mp3';
    case 'audio/wav':
    case 'audio/x-wav':
    case 'audio/wave':
      return 'wav';
    default:
      return 'bin';
  }
}

/** Optional duration from multipart field `duration_sec` (seconds). */
export function parseOptionalVoiceDurationSec(
  body: Record<string, unknown> | undefined,
): number | null {
  if (!body) return null;
  const v = body.duration_sec;
  if (v === undefined || v === null || v === '') return null;
  const n = typeof v === 'string' ? parseFloat(v) : Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 4 * 3600) return null;
  return Math.round(n * 1000) / 1000;
}

export async function uploadReviewVoiceToB2(options: {
  b2: B2Service;
  buffer: Buffer;
  mimeType: string;
  storageKey: string;
}): Promise<{ voice_note_url: string; voice_note_mime_type: string }> {
  const m = normalizeReviewVoiceMimeType(options.mimeType);
  const result = await options.b2.uploadFile(
    B2_BUCKETS.DRIVE_FILES,
    options.storageKey,
    options.buffer,
    m,
    { skipTypeValidation: true },
  );
  return {
    voice_note_url: result.url,
    voice_note_mime_type: m,
  };
}
