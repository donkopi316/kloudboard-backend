import { Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { NotificationsService } from './notifications.service';
import { SupabaseService } from '../supabase/supabase.service';

@Injectable()
export class DeadlineRemindersService {
  constructor(
    private supabase: SupabaseService,
    private notifications: NotificationsService,
  ) {}

  /**
   * Run daily at 9:00 AM UTC. Sends "due today" and "due tomorrow" notifications
   * to assignees of videos with due_date today or tomorrow, respecting
   * notif_deadline_reminders preference.
   */
  @Cron('0 9 * * *', { timeZone: 'UTC' })
  async runDeadlineReminders(): Promise<void> {
    try {
      await this.sendDueTodayAndTomorrowReminders();
    } catch (err) {
      console.warn('[DeadlineReminders] run failed:', err);
    }
  }

  async sendDueTodayAndTomorrowReminders(): Promise<void> {
    const now = new Date();
    const today = this.toDateString(now);
    const tomorrow = this.toDateString(new Date(now.getTime() + 24 * 60 * 60 * 1000));

    const service = this.supabase.getServiceClient();

    // due_date may be date or timestamptz; fetch videos due today or tomorrow
    const { data: videosRaw, error: videosError } = await service
      .from('videos')
      .select('id, title, project_id, due_date')
      .not('due_date', 'is', null)
      .gte('due_date', today)
      .lte('due_date', tomorrow);

    const videos = (videosRaw || []).filter((v: { due_date: unknown }) => {
      const d = this.normalizeDueDate(v.due_date);
      return d === today || d === tomorrow;
    });

    if (videosError) {
      console.warn('[DeadlineReminders] videos query failed:', videosError.message);
      return;
    }
    if (!videos.length) return;

    const videoIds = videos.map((v: { id: string }) => v.id);
    const { data: assigneeRows, error: assigneesError } = await service
      .from('video_assignees')
      .select('video_id, user_id')
      .in('video_id', videoIds);

    if (assigneesError || !assigneeRows?.length) {
      if (assigneesError) console.warn('[DeadlineReminders] assignees query failed:', assigneesError.message);
      return;
    }

    const userIds = [...new Set(assigneeRows.map((r: { user_id: string }) => r.user_id))];
    const prefs = await this.notifications.getPreferencesBatchDeadlineReminders(userIds);
    const assigneesByVideo = new Map<string, Array<{ user_id: string }>>();
    for (const r of assigneeRows) {
      if (!prefs.get(r.user_id)) continue;
      if (!assigneesByVideo.has(r.video_id)) assigneesByVideo.set(r.video_id, []);
      assigneesByVideo.get(r.video_id)!.push({ user_id: r.user_id });
    }

    const threeDaysAgo = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000).toISOString();
    const { data: existing } = await service
      .from('notifications')
      .select('user_id, metadata')
      .eq('type', 'deadline_reminder')
      .gte('created_at', threeDaysAgo);

    const sentSet = new Set<string>();
    for (const n of existing || []) {
      const meta = n.metadata as { video_id?: string; due_date?: string } | null;
      if (meta?.video_id && meta?.due_date) {
        sentSet.add(`${n.user_id}:${meta.video_id}:${meta.due_date}`);
      }
    }

    for (const video of videos) {
      const dueDateStr = this.normalizeDueDate(video.due_date);
      if (!dueDateStr || !(dueDateStr === today || dueDateStr === tomorrow)) continue;

      const kind = dueDateStr === today ? 'due_today' : 'due_tomorrow';
      const label = dueDateStr === today ? 'Due today' : 'Due tomorrow';
      const assignees = assigneesByVideo.get(video.id) || [];
      const videoTitle = (video.title && String(video.title).trim()) || 'Task';

      for (const { user_id } of assignees) {
        const key = `${user_id}:${video.id}:${dueDateStr}`;
        if (sentSet.has(key)) continue;

        await this.notifications.createNotification({
          userId: user_id,
          type: 'deadline_reminder',
          title: `${label}: ${videoTitle}`,
          message: `"${videoTitle}" is ${dueDateStr === today ? 'due today' : 'due tomorrow'}.`,
          link: `/dashboard/board?video=${video.id}`,
          metadata: { video_id: video.id, due_date: dueDateStr, reminder_kind: kind },
        });
        sentSet.add(key);
      }
    }
  }

  private toDateString(d: Date): string {
    return d.toISOString().slice(0, 10);
  }

  private normalizeDueDate(due: unknown): string | null {
    if (due == null) return null;
    const s = String(due).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    return null;
  }
}
