import { execFile } from 'child_process';
import { promisify } from 'util';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';

const execFileAsync = promisify(execFile);

/** Seek offset (seconds) before decoding a single frame — avoids black first frames on some encodes. */
const POSTER_SEEK_SEC = '1';

async function resolveFfmpegPath(): Promise<string> {
  if (process.env.FFMPEG_PATH?.trim()) {
    return process.env.FFMPEG_PATH.trim();
  }
  try {
    const mod = await import('ffmpeg-static');
    const p = (mod as { default?: string }).default;
    if (typeof p === 'string' && p.length > 0) return p;
  } catch {
    // optional dependency missing in some environments
  }
  return 'ffmpeg';
}

/**
 * Extract a single JPEG poster frame from a video URL (HTTPS presigned or public).
 * Uses ffmpeg; intended for grid thumbnails so the browser does not download tens of MB.
 */
export async function extractVideoPosterJpeg(signedUrl: string): Promise<Buffer> {
  const ffmpegPath = await resolveFfmpegPath();
  const out = path.join(
    os.tmpdir(),
    `vb-poster-${Date.now()}-${Math.random().toString(36).slice(2)}.jpg`,
  );
  try {
    await execFileAsync(
      ffmpegPath,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-ss',
        POSTER_SEEK_SEC,
        '-i',
        signedUrl,
        '-frames:v',
        '1',
        '-q:v',
        '5',
        out,
      ],
      { maxBuffer: 10 * 1024 * 1024, timeout: 120_000 },
    );
    return await fs.readFile(out);
  } finally {
    await fs.unlink(out).catch(() => undefined);
  }
}
