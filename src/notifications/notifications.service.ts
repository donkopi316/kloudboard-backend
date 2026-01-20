import { Injectable, NotFoundException } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { CreateNotificationDto } from './dto/create-notification.dto';
import { UpdateNotificationPreferencesDto } from './dto/update-notification-preferences.dto';

@Injectable()
export class NotificationsService {
  constructor(private supabaseService: SupabaseService) {}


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

      return { preferences: preferences || getDefaultPreferences() };
    } catch {
      return { preferences: getDefaultPreferences() };
    }
  }


  async updatePreferences(
    userId: string,
    updatePreferencesDto: UpdateNotificationPreferencesDto,
    bypassRLS: boolean = false,
  ) {
    try {
      const supabase = this.supabaseService.getClientWithRLS(bypassRLS);

      const { data, error } = await supabase
        .from('notification_preferences')
        .update({
          ...updatePreferencesDto,
          updated_at: new Date().toISOString(),
        })
        .eq('user_id', userId)
        .select();

      if (error) {
        throw new Error(`Failed to update preferences: ${error.message}`);
      }

      return { success: true, data: data?.[0] };
    } catch (error) {
      throw error;
    }
  }
}
