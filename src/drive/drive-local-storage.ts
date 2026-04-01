import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';

const DRIVE_STORAGE_ROOT =
  process.env.DRIVE_STORAGE_ROOT || path.join(process.cwd(), 'drive-storage');

function normalizeStoragePath(storagePath: string): string {
  const cleaned = String(storagePath).replace(/^\/+/, '').trim();
  if (!cleaned || cleaned.includes('..')) {
    throw new Error('Invalid storage path');
  }
  return cleaned;
}

export function getDriveFileAbsolutePath(storagePath: string): string {
  const safePath = normalizeStoragePath(storagePath);
  return path.join(DRIVE_STORAGE_ROOT, safePath);
}

export async function writeDriveFile(
  storagePath: string,
  data: Buffer | Uint8Array,
): Promise<void> {
  const absolutePath = getDriveFileAbsolutePath(storagePath);
  const dir = path.dirname(absolutePath);
  await fsp.mkdir(dir, { recursive: true });
  await fsp.writeFile(absolutePath, data);
}

export async function statDriveFile(
  storagePath: string,
): Promise<fs.Stats | null> {
  const absolutePath = getDriveFileAbsolutePath(storagePath);
  try {
    return await fsp.stat(absolutePath);
  } catch (err: any) {
    if (err && err.code === 'ENOENT') {
      return null;
    }
    throw err;
  }
}

export async function readDriveFile(
  storagePath: string,
): Promise<Buffer | null> {
  const absolutePath = getDriveFileAbsolutePath(storagePath);
  try {
    return await fsp.readFile(absolutePath);
  } catch (err: any) {
    if (err && err.code === 'ENOENT') {
      return null;
    }
    throw err;
  }
}
