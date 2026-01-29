import type { RealtimeChannel } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';

/** Cached broadcast channel per chat channel for fast broadcasts (messages, thread replies, reactions). */
const broadcastChannelCache = new Map<
  string,
  { channel: RealtimeChannel; ready: Promise<void> }
>();

export async function getOrCreateBroadcastChannel(
  supabase: SupabaseClient,
  channelId: string,
): Promise<RealtimeChannel> {
  const existing = broadcastChannelCache.get(channelId);
  if (existing) {
    await existing.ready;
    return existing.channel;
  }

  const channel = supabase.channel(`channel:${channelId}`, {
    config: { broadcast: { self: true } },
  });

  const ready = new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => {
      broadcastChannelCache.delete(channelId);
      supabase.removeChannel(channel).catch(() => {});
      reject(new Error('Broadcast channel subscribe timeout'));
    }, 8000);
    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        clearTimeout(timeout);
        resolve();
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        clearTimeout(timeout);
        broadcastChannelCache.delete(channelId);
        reject(new Error(`Broadcast subscribe failed: ${status}`));
      }
    });
  });

  broadcastChannelCache.set(channelId, { channel, ready });
  await ready;
  return channel;
}

export function removeBroadcastChannelFromCache(channelId: string): void {
  broadcastChannelCache.delete(channelId);
}
