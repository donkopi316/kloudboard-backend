import { Injectable } from '@nestjs/common';
import * as crypto from 'crypto';

const TTL_MS = 10 * 60 * 1000; // 10 minutes

export interface TwitterStatePayload {
  userId: string;
  platform: string;
  timestamp: number;
  codeVerifier: string;
  redirectUri?: string;
  projectId?: string;
}

@Injectable()
export class TwitterOAuthStateService {
  private readonly store = new Map<string, { payload: TwitterStatePayload; expires: number }>();
  private readonly cleanupInterval: ReturnType<typeof setInterval>;

  constructor() {
    this.cleanupInterval = setInterval(() => this.cleanup(), 60 * 1000);
  }

  /** Generate a short state id and store the payload. Returns the short state id for use in the authorize URL. */
  set(payload: TwitterStatePayload): string {
    const stateId = crypto.randomBytes(11).toString('base64url').replace(/=+$/, '');
    this.store.set(stateId, { payload, expires: Date.now() + TTL_MS });
    return stateId;
  }

  /** Get payload by short state id. Removes the entry (one-time use). Returns undefined if missing or expired. */
  get(stateId: string): TwitterStatePayload | undefined {
    const entry = this.store.get(stateId);
    if (!entry) return undefined;
    if (Date.now() > entry.expires) {
      this.store.delete(stateId);
      return undefined;
    }
    this.store.delete(stateId);
    return entry.payload;
  }

  private cleanup(): void {
    const now = Date.now();
    for (const [id, entry] of this.store.entries()) {
      if (now > entry.expires) this.store.delete(id);
    }
  }
}
