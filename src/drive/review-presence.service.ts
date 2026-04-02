import { Injectable } from '@nestjs/common';

/** Drop viewers if we haven't seen a heartbeat in this long. */
const HEARTBEAT_TTL_MS = 45_000;

export interface ReviewPresenceViewer {
  user_id: string;
  full_name: string;
  avatar_url?: string;
  last_seen: string;
}

interface PresenceEntry {
  userId: string;
  fullName: string;
  avatarUrl?: string;
  lastSeen: number;
}

@Injectable()
export class ReviewPresenceService {
  private readonly rooms = new Map<string, Map<string, PresenceEntry>>();

  private roomKey(projectId: string, fileId: string): string {
    return `${projectId}\x1e${fileId}`;
  }

  heartbeat(
    projectId: string,
    fileId: string,
    userId: string,
    profile: { fullName: string; avatarUrl?: string },
  ): void {
    const key = this.roomKey(projectId, fileId);
    let room = this.rooms.get(key);
    if (!room) {
      room = new Map();
      this.rooms.set(key, room);
    }
    room.set(userId, {
      userId,
      fullName: profile.fullName,
      avatarUrl: profile.avatarUrl,
      lastSeen: Date.now(),
    });
  }

  leave(projectId: string, fileId: string, userId: string): void {
    const key = this.roomKey(projectId, fileId);
    const room = this.rooms.get(key);
    if (!room) return;
    room.delete(userId);
    if (room.size === 0) {
      this.rooms.delete(key);
    }
  }

  /**
   * Active viewers for this file, excluding `excludeUserId` (typically the requester).
   * Prunes stale entries.
   */
  getViewers(
    projectId: string,
    fileId: string,
    excludeUserId?: string,
  ): ReviewPresenceViewer[] {
    const key = this.roomKey(projectId, fileId);
    const room = this.rooms.get(key);
    if (!room) return [];

    const now = Date.now();
    const out: ReviewPresenceViewer[] = [];

    for (const [uid, e] of room) {
      if (now - e.lastSeen > HEARTBEAT_TTL_MS) {
        room.delete(uid);
        continue;
      }
      if (excludeUserId && uid === excludeUserId) {
        continue;
      }
      out.push({
        user_id: e.userId,
        full_name: e.fullName,
        avatar_url: e.avatarUrl,
        last_seen: new Date(e.lastSeen).toISOString(),
      });
    }

    if (room.size === 0) {
      this.rooms.delete(key);
    }

    return out.sort((a, b) => a.last_seen.localeCompare(b.last_seen));
  }
}
