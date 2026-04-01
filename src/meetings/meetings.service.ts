import {
  Injectable,
  Logger,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { SupabaseService } from '../supabase/supabase.service';
import { GoogleCalendarService } from './google-calendar.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CreateMeetingDto } from './dto/create-meeting.dto';
import { UpdateMeetingDto } from './dto/update-meeting.dto';
import {
  expandRecurringSeries,
  parseSeriesIdFromVirtualId,
  type RecurrenceRule,
} from '../common/recurrence-utils';

@Injectable()
export class MeetingsService {
  private readonly logger = new Logger(MeetingsService.name);

  constructor(
    private supabaseService: SupabaseService,
    private googleCalendarService: GoogleCalendarService,
    private notificationsService: NotificationsService,
  ) { }

  private normalizeRecurrenceRule(raw: any): RecurrenceRule | null {
    if (!raw || typeof raw !== 'object') return null;

    const frequency = String(raw.frequency ?? '').toUpperCase();
    if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(frequency)) return null;

    const interval = Number.isFinite(raw.interval) ? Number(raw.interval) : 1;
    if (interval < 1) return null;

    const endType = String(raw.endType ?? 'NEVER').toUpperCase();
    if (!['NEVER', 'ON_DATE', 'AFTER_OCCURRENCES'].includes(endType)) return null;

    const byWeekday = Array.isArray(raw.byWeekday)
      ? this.uniqAndFilterWeekdays(raw.byWeekday)
      : undefined;
    const byMonthDay = Array.isArray(raw.byMonthDay)
      ? this.uniqAndFilterMonthDays(raw.byMonthDay)
      : undefined;

    if (endType === 'ON_DATE') {
      if (!raw.endDate || typeof raw.endDate !== 'string') return null;
      return {
        frequency: frequency as RecurrenceRule['frequency'],
        interval,
        endType: endType as RecurrenceRule['endType'],
        endDate: raw.endDate,
        ...(byWeekday ? { byWeekday } : {}),
        ...(byMonthDay ? { byMonthDay } : {}),
      };
    }

    if (endType === 'AFTER_OCCURRENCES') {
      const occurrenceCount = Number.isFinite(raw.occurrenceCount)
        ? Number(raw.occurrenceCount)
        : null;
      if (!occurrenceCount || occurrenceCount < 1) return null;
      return {
        frequency: frequency as RecurrenceRule['frequency'],
        interval,
        endType: endType as RecurrenceRule['endType'],
        occurrenceCount,
        ...(byWeekday ? { byWeekday } : {}),
        ...(byMonthDay ? { byMonthDay } : {}),
      };
    }

    return {
      frequency: frequency as RecurrenceRule['frequency'],
      interval,
      endType: 'NEVER',
      ...(byWeekday ? { byWeekday } : {}),
      ...(byMonthDay ? { byMonthDay } : {}),
    };
  }

  private uniqAndFilterWeekdays(input: unknown): number[] {
    if (!Array.isArray(input)) return [];
    const nums = input
      .map((n) => Number(n))
      .filter((n) => Number.isFinite(n))
      .map((n) => Math.trunc(n));
    const filtered = nums.filter((n) => n >= 0 && n <= 6);
    return Array.from(new Set(filtered)).sort((a, b) => a - b);
  }

  private uniqAndFilterMonthDays(input: unknown): number[] {
    if (!Array.isArray(input)) return [];
    const nums = input
      .map((n) => Number(n))
      .filter((n) => Number.isFinite(n))
      .map((n) => Math.trunc(n));
    const filtered = nums.filter((n) => n >= 1 && n <= 31);
    return Array.from(new Set(filtered)).sort((a, b) => a - b);
  }


  async getMeetings(projectId: string, userId: string, accessToken?: string, fromDate?: string, toDate?: string) {
    try {
      let supabase: Awaited<ReturnType<SupabaseService['getServiceClient']>> | Awaited<ReturnType<SupabaseService['getAuthenticatedClient']>> | ReturnType<SupabaseService['getClient']>;
      try {
        supabase = this.supabaseService.getServiceClient();
      } catch {
        if (accessToken) {
          supabase = await this.supabaseService.getAuthenticatedClient(accessToken);
        } else {
          supabase = this.supabaseService.getClient();
        }
        this.logger.debug('[getMeetings] using authenticated/anon client (service role not configured)');
      }

      const { data: project, error: projectError } = await supabase
        .from('projects')
        .select('user_id')
        .eq('id', projectId)
        .maybeSingle();

      if (projectError) {
        this.logger.warn(`[getMeetings] project lookup error: ${projectError.message} (projectId=${projectId})`);
        return { meetings: [] };
      }
      if (!project) {
        this.logger.debug(`[getMeetings] project not found: ${projectId}`);
        return { meetings: [] };
      }

      const isOwner = project.user_id === userId;
      if (!isOwner) {
        const { data: member, error: memberError } = await supabase
          .from('project_members')
          .select('role')
          .eq('project_id', projectId)
          .eq('user_id', userId)
          .maybeSingle();

        if (memberError) {
          this.logger.warn(`[getMeetings] project_members lookup error: ${memberError.message}`);
          return { meetings: [] };
        }
        if (!member) {
          this.logger.debug(`[getMeetings] user ${userId} is not owner or member of project ${projectId}`);
          return { meetings: [] };
        }
      }

      let meetingsQuery = supabase
        .from('meetings')
        .select('*')
        .eq('project_id', projectId);

      if (fromDate && toDate) {
        meetingsQuery = meetingsQuery.or(`is_recurring.eq.true,and(scheduled_for.gte.${fromDate},scheduled_for.lte.${toDate})`);
      }

      const { data: meetings, error } = await meetingsQuery
        .order('scheduled_for', { ascending: true });

      if (error) {
        this.logger.warn(`[getMeetings] meetings query error: ${error.message} (code=${error.code}, details=${JSON.stringify(error.details)})`);
        return { meetings: [] };
      }

      const list = meetings ?? [];

      const now = new Date();
      const horizonStart = fromDate ? new Date(fromDate) : new Date(now.getTime() - 6 * 30 * 24 * 60 * 60 * 1000);
      const horizonEnd = toDate ? new Date(toDate) : new Date(now.getTime() + 12 * 30 * 24 * 60 * 60 * 1000);

      const expanded: any[] = [];
      for (const row of list) {
        const isRecurring = Boolean((row as any).is_recurring);
        const recurrenceRule = isRecurring ? this.normalizeRecurrenceRule((row as any).recurrence_rule) : null;

        const startIso = (row as any).start_time ?? (row as any).scheduled_for;
        const endIso = (row as any).end_time;

        if (recurrenceRule && startIso && endIso) {
          const occurrences = expandRecurringSeries({
            seriesId: String((row as any).id),
            recurrenceRule,
            startIso: String(startIso),
            endIso: String(endIso),
            horizonStart,
            horizonEnd,
          });

          expanded.push(
            ...occurrences.map((o) => ({
              ...row,
              id: o.id,
              scheduled_for: o.startIso,
              start_time: o.startIso,
              end_time: o.endIso,
              _virtual: o._virtual,
              _parentId: o._parentId,
              _occurrenceNumber: o.occurrenceNumber,
            })),
          );
        } else {
          expanded.push(row);
        }
      }

      // Keep order stable for UI filtering.
      expanded.sort((a, b) => new Date(a.start_time ?? a.scheduled_for).getTime() - new Date(b.start_time ?? b.scheduled_for).getTime());

      this.logger.log(`[getMeetings] projectId=${projectId} returning ${expanded.length} meeting(s)`);
      return { meetings: expanded };
    } catch (err) {
      this.logger.error(`[getMeetings] exception: ${err instanceof Error ? err.message : String(err)}`, err instanceof Error ? err.stack : undefined);
      return { meetings: [] };
    }
  }


  async createMeeting(
    projectId: string,
    userId: string,
    createMeetingDto: CreateMeetingDto,
  ) {
    const supabase = this.supabaseService.getServiceClient();

    const { data: project } = await supabase
      .from('projects')
      .select('user_id')
      .eq('id', projectId)
      .maybeSingle();

    if (!project) {
      throw new NotFoundException('Project not found');
    }

    const isOwner = project.user_id === userId;
    if (!isOwner) {
      const { data: member, error: memberError } = await supabase
        .from('project_members')
        .select('role')
        .eq('project_id', projectId)
        .eq('user_id', userId)
        .maybeSingle();

      if (memberError || !member) {
        throw new ForbiddenException('You do not have access to this project');
      }
    }

    const rawAttendees = createMeetingDto.attendees ?? [];
    this.logger.log(`[createMeeting] Request received with ${rawAttendees.length} attendee(s) from client`);

    // Organizer email: used so we only send Google invite emails to external guests, not to the calendar owner.
    const { data: organizerUser } = await supabase
      .from('users')
      .select('email')
      .eq('id', userId)
      .maybeSingle();
    const organizerEmail = (organizerUser as { email?: string } | null)?.email?.trim() ?? undefined;

    const startIso = createMeetingDto.scheduledFor;
    const endIso =
      createMeetingDto.endTime ||
      new Date(new Date(startIso).getTime() + 60 * 60 * 1000).toISOString();

    // Normalize attendees: valid emails only (Google sends invitations when sendUpdates=all)
    const attendeeList = rawAttendees
      .map((a) => ({ email: (a.email ?? '').trim(), name: a.name?.trim() }))
      .filter((a) => a.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a.email));
    if (attendeeList.length > 0) {
      this.logger.log(`[createMeeting] Passing ${attendeeList.length} attendee(s) to Google Calendar: ${attendeeList.map((a) => a.email).join(', ')}`);
    }

    let meetLink = createMeetingDto.googleMeetUrl?.trim() ?? '';
    let googleEventId: string | null = null;
    try {
      const calendarResult = await this.googleCalendarService.createEvent(userId, {
        title: createMeetingDto.title?.trim() ?? '',
        description: createMeetingDto.description?.trim() || undefined,
        startTime: startIso,
        endTime: endIso,
        attendees: attendeeList.length > 0 ? attendeeList : undefined,
        organizerEmail,
      });
      if (calendarResult?.meetLink) {
        meetLink = calendarResult.meetLink;
      }
      if (calendarResult?.eventId) {
        googleEventId = calendarResult.eventId;
      }
      if (attendeeList.length > 0 && !calendarResult) {
        this.logger.warn(
          `[createMeeting] Invitations were NOT sent: Google Calendar is not connected for this user. Connect Google in account/settings to send invites.`,
        );
      }
    } catch (err) {
      this.logger.warn(
        `[createMeeting] Google Calendar sync failed: ${err instanceof Error ? err.message : String(err)}`,
      );
      // Continue to save meeting locally without Meet link
    }

    const insertRow: Record<string, unknown> = {
      project_id: projectId,
      organizer_id: userId,
      created_by: userId,
      title: createMeetingDto.title?.trim() ?? '',
      scheduled_for: startIso,
      start_time: startIso,
      end_time: endIso,
      created_at: new Date().toISOString(),
    };
    if (createMeetingDto.description != null && createMeetingDto.description !== '') {
      insertRow.description = createMeetingDto.description.trim();
    }
    insertRow.meet_link = meetLink;
    if (meetLink !== '') {
      insertRow.google_meet_url = meetLink;
    }
    if (googleEventId) {
      insertRow.google_event_id = googleEventId;
    }

    if (createMeetingDto.recurrence !== undefined) {
      if (createMeetingDto.recurrence.enabled) {
        const recurrenceRule = this.normalizeRecurrenceRule(createMeetingDto.recurrence);
        if (!recurrenceRule) {
          throw new NotFoundException('Invalid recurrence rule');
        }
        insertRow.is_recurring = true;
        insertRow.recurrence_rule = recurrenceRule;
      } else {
        insertRow.is_recurring = false;
        insertRow.recurrence_rule = null;
      }
    }

    const { data, error } = await supabase
      .from('meetings')
      .insert(insertRow)
      .select();

    if (error) {
      throw new Error(`Failed to create meeting: ${error.message}${error.details ? ` (${JSON.stringify(error.details)})` : ''}`);
    }

    const meeting = data?.[0] as { id?: string; title?: string; meet_link?: string } | undefined;
    const meetingTitle = (meeting?.title && String(meeting.title).trim()) || 'a meeting';

    // Create in-app notifications for attendees (when added to meetings or events)
    if (attendeeList.length > 0 && meeting?.id) {
      try {
        const emails = attendeeList.map((a) => a.email);
        const { data: users } = await supabase
          .from('users')
          .select('id')
          .in('email', emails);

        const attendeeUserIds = (users ?? []).map((u) => u.id).filter((id) => id && id !== userId);

        for (const attendeeUserId of attendeeUserIds) {
          await this.notificationsService.createNotification({
            userId: attendeeUserId,
            type: 'meeting_invitation',
            title: `Meeting invitation: ${meetingTitle}`,
            message: `You were added to "${meetingTitle}"`,
            link: meetLink ? `/dashboard/calendar?project=${projectId}` : undefined,
            metadata: { meetingId: meeting.id, projectId },
          });
        }
        if (attendeeUserIds.length > 0) {
          this.logger.log(`[createMeeting] Sent ${attendeeUserIds.length} meeting invitation notification(s)`);
        }
      } catch (err) {
        this.logger.warn(
          `[createMeeting] Failed to create meeting notifications: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    return { success: true, data: data?.[0], googleEventCreated: !!googleEventId };
  }


  async getMeeting(meetingId: string) {
    const seriesMeetingId = parseSeriesIdFromVirtualId(meetingId);
    const supabase = this.supabaseService.getServiceClient();

    const { data: meeting, error } = await supabase
      .from('meetings')
      .select(
        `
        *,
        attendees:meeting_attendees(
          id,
          user_id,
          status
        )
      `,
      )
      .eq('id', seriesMeetingId)
      .single();

    if (error || !meeting) {
      throw new NotFoundException('Meeting not found');
    }

    return { meeting };
  }

  async updateMeeting(
    meetingId: string,
    userId: string,
    updateMeetingDto: UpdateMeetingDto,
  ) {
    const supabase = this.supabaseService.getServiceClient();

    const seriesMeetingId = parseSeriesIdFromVirtualId(meetingId);

    const { data: meeting, error: fetchError } = await supabase
      .from('meetings')
      .select('id, project_id')
      .eq('id', seriesMeetingId)
      .single();

    if (fetchError || !meeting) {
      throw new NotFoundException('Meeting not found');
    }

    const { data: project } = await supabase
      .from('projects')
      .select('user_id')
      .eq('id', meeting.project_id)
      .maybeSingle();

    if (!project) {
      throw new NotFoundException('Project not found');
    }

    const isOwner = project.user_id === userId;
    if (!isOwner) {
      const { data: member, error: memberError } = await supabase
        .from('project_members')
        .select('role')
        .eq('project_id', meeting.project_id)
        .eq('user_id', userId)
        .maybeSingle();

      if (memberError || !member) {
        throw new ForbiddenException('You do not have access to this project');
      }
    }

    const updateRow: Record<string, unknown> = {};
    if (updateMeetingDto.title !== undefined) {
      updateRow.title = updateMeetingDto.title.trim();
    }
    if (updateMeetingDto.description !== undefined) {
      updateRow.description = updateMeetingDto.description?.trim() ?? null;
    }
    if (updateMeetingDto.scheduledFor !== undefined) {
      updateRow.scheduled_for = updateMeetingDto.scheduledFor;
      updateRow.start_time = updateMeetingDto.scheduledFor;
    }
    if (updateMeetingDto.endTime !== undefined) {
      updateRow.end_time = updateMeetingDto.endTime;
    }
    if (updateMeetingDto.googleMeetUrl !== undefined) {
      const meetLink = updateMeetingDto.googleMeetUrl?.trim() ?? '';
      updateRow.meet_link = meetLink;
      updateRow.google_meet_url = meetLink || null;
    }

    if (updateMeetingDto.recurrence !== undefined) {
      if (updateMeetingDto.recurrence.enabled) {
        const recurrenceRule = this.normalizeRecurrenceRule(updateMeetingDto.recurrence);
        if (!recurrenceRule) {
          throw new NotFoundException('Invalid recurrence rule');
        }
        updateRow.is_recurring = true;
        updateRow.recurrence_rule = recurrenceRule;
      } else {
        updateRow.is_recurring = false;
        updateRow.recurrence_rule = null;
      }
    }

    if (Object.keys(updateRow).length === 0) {
      const { data: existing } = await supabase
        .from('meetings')
        .select()
        .eq('id', seriesMeetingId)
        .single();
      return { success: true, data: existing };
    }

    const { data, error } = await supabase
      .from('meetings')
      .update(updateRow)
      .eq('id', seriesMeetingId)
      .select();

    if (error) {
      throw new Error(`Failed to update meeting: ${error.message}`);
    }

    return { success: true, data: data?.[0] };
  }

  async deleteMeeting(meetingId: string, userId: string) {
    const supabase = this.supabaseService.getServiceClient();

    const seriesMeetingId = parseSeriesIdFromVirtualId(meetingId);
    const { data: meeting, error: fetchError } = await supabase
      .from('meetings')
      .select('id, project_id, organizer_id, google_event_id')
      .eq('id', seriesMeetingId)
      .single();

    if (fetchError || !meeting) {
      throw new NotFoundException('Meeting not found');
    }

    const { data: project } = await supabase
      .from('projects')
      .select('user_id')
      .eq('id', meeting.project_id)
      .maybeSingle();

    if (!project) {
      throw new NotFoundException('Project not found');
    }

    const isOwner = project.user_id === userId;
    if (!isOwner) {
      const { data: member, error: memberError } = await supabase
        .from('project_members')
        .select('role')
        .eq('project_id', meeting.project_id)
        .eq('user_id', userId)
        .maybeSingle();

      if (memberError || !member) {
        throw new ForbiddenException('You do not have access to this project');
      }
    }

    const organizerId = (meeting as { organizer_id?: string }).organizer_id;
    const googleEventId = (meeting as { google_event_id?: string | null }).google_event_id;
    if (googleEventId && organizerId) {
      try {
        await this.googleCalendarService.deleteEvent(organizerId, googleEventId);
      } catch {
        // Continue to delete locally even if Google delete fails
      }
    }

    const { error } = await supabase
      .from('meetings')
      .delete()
      .eq('id', seriesMeetingId);

    if (error) {
      throw new Error(`Failed to delete meeting: ${error.message}`);
    }

    return { success: true };
  }

  /**
   * Run sync-from-Google for a single user (e.g. when they click "Refresh" or open calendar).
   */
  async syncMeetingsDeletedInGoogleForUser(userId: string): Promise<{ success: boolean; removed?: number }> {
    try {
      return await this.syncMeetingsDeletedInGoogleForUserImpl(userId);
    } catch (err) {
      this.logger.warn(`[syncMeetingsDeletedInGoogleForUser] ${err instanceof Error ? err.message : String(err)}`);
      return { success: true, removed: 0 };
    }
  }

  private async syncMeetingsDeletedInGoogleForUserImpl(userId: string): Promise<{ success: boolean; removed?: number }> {
    const supabase = this.supabaseService.getServiceClient();
    const now = new Date();
    const from = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const to = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000).toISOString();
    let removed = 0;

    const checkAndDelete = async (
      meeting: { id: string; organizer_id?: string; google_event_id?: string; title?: string; scheduled_for?: string; meet_link?: string; google_meet_url?: string },
    ): Promise<boolean> => {
      try {
        const organizerId = meeting.organizer_id;
        const googleEventId = meeting.google_event_id;
        if (organizerId && googleEventId) {
          const stillExists = await this.googleCalendarService.getEventOrNull(organizerId, googleEventId);
          if (stillExists === null) {
            const { error } = await supabase.from('meetings').delete().eq('id', meeting.id);
            if (!error) {
              removed++;
              return true;
            }
          }
          return false;
        }
        const link = meeting.meet_link ?? '';
        const url = meeting.google_meet_url ?? '';
        if (!link?.trim() && !url?.trim()) return false;
        const title = (meeting.title ?? '').trim();
        const scheduledFor = meeting.scheduled_for;
        if (!scheduledFor) return false;
        const scheduled = new Date(scheduledFor).getTime();
        const windowStart = new Date(scheduled - 60 * 60 * 1000).toISOString();
        const windowEnd = new Date(scheduled + 60 * 60 * 1000).toISOString();
        const googleEvents = await this.googleCalendarService.listEvents(organizerId!, windowStart, windowEnd);
        const match = googleEvents.some((e) => {
          const sameTitle = (e.summary ?? '').trim() === title;
          const start = e.start ? new Date(e.start).getTime() : 0;
          return sameTitle && Math.abs(start - scheduled) < 2 * 60 * 1000;
        });
        if (!match) {
          const { error } = await supabase.from('meetings').delete().eq('id', meeting.id);
          if (!error) {
            removed++;
            return true;
          }
        }
      } catch (err) {
        this.logger.warn(`[syncMeetingsDeletedInGoogleForUser] checkAndDelete error: ${err instanceof Error ? err.message : String(err)}`);
      }
      return false;
    };

    try {
      // Check if google_event_id column exists (migration may not be run yet)
      const { data: withId, error: withIdError } = await supabase
        .from('meetings')
        .select('id, organizer_id, google_event_id')
        .eq('organizer_id', userId)
        .not('google_event_id', 'is', null)
        .gte('scheduled_for', from)
        .lte('scheduled_for', to);

      type MeetingRow = { id: string; organizer_id?: string; google_event_id?: string; title?: string; scheduled_for?: string; meet_link?: string; google_meet_url?: string };
      const hasGoogleEventIdColumn = !withIdError;
      if (hasGoogleEventIdColumn && withId?.length) {
        for (const m of withId) {
          await checkAndDelete(m as unknown as MeetingRow);
        }
      }

      // Legacy: meetings with meet link (and no google_event_id if column exists)
      const legacySelect = 'id, organizer_id, title, scheduled_for, meet_link, google_meet_url' + (hasGoogleEventIdColumn ? ', google_event_id' : '');
      let legacyQuery = supabase
        .from('meetings')
        .select(legacySelect)
        .eq('organizer_id', userId)
        .gte('scheduled_for', from)
        .lte('scheduled_for', to);
      if (hasGoogleEventIdColumn) {
        legacyQuery = legacyQuery.is('google_event_id', null);
      }
      const { data: legacy, error: legacyError } = await legacyQuery;

      if (!legacyError && legacy?.length) {
        const withMeetLink = legacy.filter((m) => {
          const link = (m as { meet_link?: string }).meet_link ?? '';
          const url = (m as { google_meet_url?: string }).google_meet_url ?? '';
          return (link && link.trim() !== '') || (url && url.trim() !== '');
        });
        for (const m of withMeetLink) {
          await checkAndDelete(m as unknown as MeetingRow);
        }
      }

      return { success: true, removed };
    } catch (err) {
      this.logger.warn(`[syncMeetingsDeletedInGoogleForUserImpl] ${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  /**
   * Sync deletions: for meetings that have a google_event_id, check if the event still exists
   * in Google Calendar; if not (deleted or cancelled), delete the meeting in Kloudboard.
   * Also syncs "legacy" meetings (no google_event_id but have meet_link): list Google events
   * for that time and delete the meeting if no matching event is found.
   * Runs every 15 minutes.
   */
  @Cron('*/15 * * * *', { timeZone: 'UTC' })
  async syncMeetingsDeletedInGoogle(): Promise<void> {
    try {
      const supabase = this.supabaseService.getServiceClient();

      const { data: usersWithGoogle, error: usersError } = await supabase
        .from('users')
        .select('id')
        .not('google_refresh_token', 'is', null);

      if (usersError || !usersWithGoogle?.length) {
        return;
      }

      const userIds = usersWithGoogle.map((u) => u.id).filter(Boolean);
      const now = new Date();
      const from = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();
      const to = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000).toISOString();

      let deleted = 0;

      // 1) Meetings with google_event_id: check by event ID
      const { data: meetingsWithId, error: meetingsError } = await supabase
        .from('meetings')
        .select('id, organizer_id, google_event_id')
        .not('google_event_id', 'is', null)
        .in('organizer_id', userIds)
        .gte('scheduled_for', from)
        .lte('scheduled_for', to);

      if (!meetingsError && meetingsWithId?.length) {
        for (const meeting of meetingsWithId) {
          const organizerId = (meeting as { organizer_id?: string }).organizer_id;
          const googleEventId = (meeting as { google_event_id?: string }).google_event_id;
          if (!organizerId || !googleEventId) continue;

          const stillExists = await this.googleCalendarService.getEventOrNull(organizerId, googleEventId);
          if (stillExists !== null) continue;

          const { error: delError } = await supabase
            .from('meetings')
            .delete()
            .eq('id', (meeting as { id: string }).id);

          if (!delError) {
            deleted++;
            this.logger.log(`[syncMeetingsDeletedInGoogle] Deleted meeting ${(meeting as { id: string }).id} (Google event ${googleEventId} no longer exists)`);
          }
        }
      }

      // 2) Legacy meetings (no google_event_id but have meet_link): list Google events and remove if no match
      const { data: legacyMeetings, error: legacyError } = await supabase
        .from('meetings')
        .select('id, organizer_id, title, scheduled_for, meet_link, google_meet_url, google_event_id')
        .in('organizer_id', userIds)
        .is('google_event_id', null)
        .gte('scheduled_for', from)
        .lte('scheduled_for', to);

      if (!legacyError && legacyMeetings?.length) {
        const withMeetLink = legacyMeetings.filter((m) => {
          const link = (m as { meet_link?: string }).meet_link ?? '';
          const url = (m as { google_meet_url?: string }).google_meet_url ?? '';
          return (link && link.trim() !== '') || (url && url.trim() !== '');
        });
        for (const meeting of withMeetLink) {
          const organizerId = (meeting as { organizer_id?: string }).organizer_id;
          const title = (meeting as { title?: string }).title ?? '';
          const scheduledFor = (meeting as { scheduled_for?: string }).scheduled_for;
          if (!organizerId || !scheduledFor) continue;

          const scheduled = new Date(scheduledFor).getTime();
          const windowStart = new Date(scheduled - 60 * 60 * 1000).toISOString();
          const windowEnd = new Date(scheduled + 60 * 60 * 1000).toISOString();
          const googleEvents = await this.googleCalendarService.listEvents(organizerId, windowStart, windowEnd);

          const normalizedTitle = title.trim();
          const match = googleEvents.some((e) => {
            const sameTitle = (e.summary ?? '').trim() === normalizedTitle;
            const start = e.start ? new Date(e.start).getTime() : 0;
            const sameTime = Math.abs(start - scheduled) < 2 * 60 * 1000;
            return sameTitle && sameTime;
          });
          if (match) continue;

          const { error: delError } = await supabase
            .from('meetings')
            .delete()
            .eq('id', (meeting as { id: string }).id);

          if (!delError) {
            deleted++;
            this.logger.log(`[syncMeetingsDeletedInGoogle] Deleted legacy meeting ${(meeting as { id: string }).id} (no matching event in Google: "${normalizedTitle}")`);
          }
        }
      }

      if (deleted > 0) {
        this.logger.log(`[syncMeetingsDeletedInGoogle] Removed ${deleted} meeting(s) that were deleted in Google Calendar`);
      }
    } catch (err) {
      this.logger.warn(
        `[syncMeetingsDeletedInGoogle] failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
}
