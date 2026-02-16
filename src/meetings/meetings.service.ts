import {
  Injectable,
  Logger,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { GoogleCalendarService } from './google-calendar.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CreateMeetingDto } from './dto/create-meeting.dto';
import { UpdateMeetingDto } from './dto/update-meeting.dto';

@Injectable()
export class MeetingsService {
  private readonly logger = new Logger(MeetingsService.name);

  constructor(
    private supabaseService: SupabaseService,
    private googleCalendarService: GoogleCalendarService,
    private notificationsService: NotificationsService,
  ) { }


  async getMeetings(projectId: string, userId: string, accessToken?: string) {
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

      const { data: meetings, error } = await supabase
        .from('meetings')
        .select('*')
        .eq('project_id', projectId)
        .order('scheduled_for', { ascending: true });

      if (error) {
        this.logger.warn(`[getMeetings] meetings query error: ${error.message} (code=${error.code}, details=${JSON.stringify(error.details)})`);
        return { meetings: [] };
      }

      const list = meetings ?? [];
      this.logger.log(`[getMeetings] projectId=${projectId} returning ${list.length} meeting(s)`);
      return { meetings: list };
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
    try {
      const calendarResult = await this.googleCalendarService.createEvent(userId, {
        title: createMeetingDto.title?.trim() ?? '',
        description: createMeetingDto.description?.trim() || undefined,
        startTime: startIso,
        endTime: endIso,
        attendees: attendeeList.length > 0 ? attendeeList : undefined,
      });
      if (calendarResult?.meetLink) {
        meetLink = calendarResult.meetLink;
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

    return { success: true, data: data?.[0] };
  }


  async getMeeting(meetingId: string) {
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
      .eq('id', meetingId)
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

    const { data: meeting, error: fetchError } = await supabase
      .from('meetings')
      .select('id, project_id')
      .eq('id', meetingId)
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

    if (Object.keys(updateRow).length === 0) {
      const { data: existing } = await supabase
        .from('meetings')
        .select()
        .eq('id', meetingId)
        .single();
      return { success: true, data: existing };
    }

    const { data, error } = await supabase
      .from('meetings')
      .update(updateRow)
      .eq('id', meetingId)
      .select();

    if (error) {
      throw new Error(`Failed to update meeting: ${error.message}`);
    }

    return { success: true, data: data?.[0] };
  }

  async deleteMeeting(meetingId: string, userId: string) {
    const supabase = this.supabaseService.getServiceClient();

    const { data: meeting, error: fetchError } = await supabase
      .from('meetings')
      .select('id, project_id')
      .eq('id', meetingId)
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

    const { error } = await supabase
      .from('meetings')
      .delete()
      .eq('id', meetingId);

    if (error) {
      throw new Error(`Failed to delete meeting: ${error.message}`);
    }

    return { success: true };
  }
}
