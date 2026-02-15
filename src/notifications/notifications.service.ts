import { Injectable, NotFoundException } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { CreateNotificationDto } from './dto/create-notification.dto';
import { UpdateNotificationPreferencesDto } from './dto/update-notification-preferences.dto';

@Injectable()
export class NotificationsService {
  constructor(private supabaseService: SupabaseService) { }

  /**
   * Create a notification for a user. Uses service client so it can create for any user.
   * Does not throw; returns null on failure so callers (e.g. add assignee) still succeed.
   */
  async createNotification(params: {
    userId: string;
    type: string;
    title: string;
    message: string;
    link?: string;
    metadata?: Record<string, unknown>;
  }): Promise<{ id: string } | null> {
    try {
      const supabase = this.supabaseService.getServiceClient();
      const { data, error } = await supabase
        .from('notifications')
        .insert({
          user_id: params.userId,
          type: params.type,
          title: params.title,
          message: params.message,
          link: params.link ?? null,
          read: false,
          email_sent: false,
          metadata: params.metadata ?? {},
        })
        .select('id')
        .single();

      if (error) {
        console.warn('[Notifications] createNotification failed:', error.message);
        return null;
      }
      return data;
    } catch (err) {
      console.warn('[Notifications] createNotification error:', err);
      return null;
    }
  }

  async getNotifications(
    userId: string,
    limit: number = 20,
    offset: number = 0,
    bypassRLS: boolean = false,
  ) {
    try {
      const supabase = this.supabaseService.getClientWithRLS(bypassRLS);

      const {
        data: notifications,
        error,
        count,
      } = await supabase
        .from('notifications')
        .select('*', { count: 'exact' })
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1);

      if (error) {
        throw new Error(`Failed to fetch notifications: ${error.message}`);
      }

      return {
        notifications: notifications || [],
        count: count || 0,
        limit,
        offset,
      };
    } catch (error) {
      throw error;
    }
  }


  async getUnreadCount(userId: string, bypassRLS: boolean = false) {
    try {
      const supabase = this.supabaseService.getClientWithRLS(bypassRLS);

      const { data, error, count } = await supabase
        .from('notifications')
        .select('*', { count: 'exact' })
        .eq('user_id', userId)
        .eq('read', false);

      if (error) {
        throw new Error(`Failed to fetch unread count: ${error.message}`);
      }

      return { unreadCount: count || 0 };
    } catch (error) {
      throw error;
    }
  }


  async markAsRead(userId: string, notificationId: string, bypassRLS: boolean = false) {
    try {
      const supabase = this.supabaseService.getClientWithRLS(bypassRLS);

      const { data: notification, error: fetchError } = await supabase
        .from('notifications')
        .select('user_id')
        .eq('id', notificationId)
        .single();

      if (fetchError || !notification) {
        throw new NotFoundException('Notification not found');
      }

      if (notification.user_id !== userId) {
        throw new Error('Unauthorized');
      }

      const { data, error } = await supabase
        .from('notifications')
        .update({ read: true })
        .eq('id', notificationId)
        .select();

      if (error) {
        throw new Error(`Failed to update notification: ${error.message}`);
      }

      return { success: true, data: data?.[0] };
    } catch (error) {
      throw error;
    }
  }


  async markAllAsRead(userId: string, bypassRLS: boolean = false) {
    try {
      const supabase = this.supabaseService.getClientWithRLS(bypassRLS);

      const { error } = await supabase
        .from('notifications')
        .update({ read: true })
        .eq('user_id', userId)
        .eq('read', false);


      if (error) {
        throw new Error(`Failed to update notifications: ${error.message}`);
      }

      return { success: true };
    } catch (error) {
      throw error;
    }
  }


  /**
   * Get notification_preferences for multiple users (e.g. for deadline reminders).
   * Returns a Map of userId -> true if notif_deadline_reminders is enabled, false otherwise.
   * Uses service client; missing users default to true (opt-in to reminders).
   */
  async getPreferencesBatchDeadlineReminders(userIds: string[]): Promise<Map<string, boolean>> {
    const result = new Map<string, boolean>();
    const unique = [...new Set(userIds)].filter(Boolean);
    if (unique.length === 0) return result;
    try {
      const supabase = this.supabaseService.getServiceClient();
      const { data: rows, error } = await supabase
        .from('notification_preferences')
        .select('user_id, notif_deadline_reminders')
        .in('user_id', unique);
      if (error) {
        console.warn('[Notifications] getPreferencesBatchDeadlineReminders failed:', error.message);
        unique.forEach((id) => result.set(id, true));
        return result;
      }
      for (const row of rows || []) {
        result.set(row.user_id, row.notif_deadline_reminders !== false);
      }
      for (const id of unique) {
        if (!result.has(id)) result.set(id, true);
      }
      return result;
    } catch (err) {
      console.warn('[Notifications] getPreferencesBatchDeadlineReminders error:', err);
      unique.forEach((id) => result.set(id, true));
      return result;
    }
  }

  async getPreferences(userId: string, accessToken?: string, bypassRLS: boolean = false) {
    const getDefaultPreferences = () => ({
      user_id: userId,
      chat_audio_all_messages: false,
      chat_audio_replies: true,
      chat_audio_mentions: true,
      chat_audio_starred_channels: true,
      chat_audio_direct_messages: true,
      chat_desktop_enabled: true,
      notif_chat_mentions: true,
      notif_payment_requests: true,
      notif_added_to_card: true,
      notif_deadline_reminders: true,
      notif_system_messages: true,
      notif_payment_confirmations: true,
      notif_meeting_invitations: true,
      notif_task_assignments: true,
      notif_project_updates: true,
      email_high_priority: true,
      email_medium_priority: true,
      email_low_priority: false,
      email_digest_frequency: 'daily',
      audio_enabled: true,
      audio_volume: 0.25,
    });

    try {
      const supabase = accessToken
        ? await this.supabaseService.getAuthenticatedClient(accessToken)
        : this.supabaseService.getClientWithRLS(bypassRLS);

      let { data: preferences, error } = await supabase
        .from('notification_preferences')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle();

      if (error && error.code !== 'PGRST116') {
        if (error.message?.includes('schema cache') || error.message?.includes('relation')) {
          console.warn(
            '[Notifications] notification_preferences table missing. Run migration: supabase/migrations/create_notification_preferences.sql',
          );
        }
        return { preferences: getDefaultPreferences() };
      }

      if (!preferences) {
        const defaultPrefs = getDefaultPreferences();

        try {
          const { data: created, error: createError } = await supabase
            .from('notification_preferences')
            .insert(defaultPrefs)
            .select();

          if (createError) {
            return { preferences: defaultPrefs };
          }

          preferences = created?.[0];
        } catch {
          return { preferences: defaultPrefs };
        }
      }

      // Ensure audio_volume is always returned as a number (including 0); Supabase may return numeric as string
      if (preferences) {
        const raw = preferences.audio_volume;
        if (raw !== undefined && raw !== null) {
          const num = typeof raw === 'number' ? raw : parseFloat(String(raw));
          if (Number.isFinite(num) && !isNaN(num)) {
            preferences.audio_volume = Math.min(1, Math.max(0, num));
          }
        }
      }

      // Log for debugging - ensure we're returning the actual saved value
      if (preferences && preferences.audio_volume !== undefined) {
        console.log('[Notifications] Returning audio_volume:', preferences.audio_volume, 'type:', typeof preferences.audio_volume);
      }

      return { preferences: preferences || getDefaultPreferences() };
    } catch {
      return { preferences: getDefaultPreferences() };
    }
  }


  /** True when the error indicates the notification_preferences table does not exist yet. */
  private isTableMissingError(error: unknown): boolean {
    const msg = error instanceof Error ? error.message : String(error);
    return (
      msg.includes('schema cache') ||
      msg.includes('notification_preferences') && (msg.includes('relation') || msg.includes('not find'))
    );
  }

  async updatePreferences(
    userId: string,
    updatePreferencesDto: UpdateNotificationPreferencesDto,
    bypassRLS: boolean = false,
    accessToken?: string | null,
  ) {
    // Build update payload; ensure audio_volume is a number (0–1) so Postgres numeric column accepts it
    const updateData: Record<string, unknown> = {
      ...updatePreferencesDto,
      updated_at: new Date().toISOString(),
    };
    if (updatePreferencesDto.audio_volume !== undefined) {
      const v = Number(updatePreferencesDto.audio_volume);
      updateData.audio_volume = Number.isFinite(v) && !isNaN(v)
        ? Math.min(1, Math.max(0, v))
        : updatePreferencesDto.audio_volume;
    }

    // Upsert: insert if no row exists, otherwise update (handles new users)
    const upsertPayload = { user_id: userId, ...updateData };

    const attemptUpsert = async (
      client: Awaited<ReturnType<SupabaseService['getAuthenticatedClient']>> | ReturnType<SupabaseService['getClientWithRLS']>,
    ) => {
      return client
        .from('notification_preferences')
        .upsert(upsertPayload, { onConflict: 'user_id' })
        .select();
    };

    let usedServiceClient = false;
    let serviceClientError: unknown = null;

    try {
      const serviceClient = this.supabaseService.getClientWithRLS(true);
      usedServiceClient = true;
      const { data, error } = await attemptUpsert(serviceClient);
      if (!error) {
        const prefs = data?.[0];
        return { success: true, preferences: prefs, data: prefs };
      }

      serviceClientError = error;
      if (!this.isTableMissingError(error)) {
        throw new Error(`Failed to update preferences: ${error.message}`);
      }
      console.warn(
        '[Notifications] Service client update failed (will retry with user-scoped client):',
        error.message || error,
      );
    } catch (error: any) {
      serviceClientError = error;
      if (usedServiceClient && !this.isTableMissingError(error)) {
        throw error;
      }
    }

    // Fallback to authenticated client (or anon with RLS) if service client is unavailable or misconfigured.
    try {
      const fallbackClient = accessToken
        ? await this.supabaseService.getAuthenticatedClient(accessToken)
        : this.supabaseService.getClientWithRLS(bypassRLS);

      const { data, error } = await attemptUpsert(fallbackClient);
      if (error) {
        throw new Error(`Failed to update preferences: ${error.message}`);
      }

      const prefs = data?.[0];
      return { success: true, preferences: prefs, data: prefs };
    } catch (error: any) {
      if (this.isTableMissingError(error) || this.isTableMissingError(serviceClientError)) {
        console.warn(
          '[Notifications] notification_preferences table missing. Run migration: supabase/migrations/create_notification_preferences.sql',
        );
      }
      throw error;
    }
  }
}
