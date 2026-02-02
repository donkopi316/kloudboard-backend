import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { CreateMeetingDto } from './dto/create-meeting.dto';

@Injectable()
export class MeetingsService {
  constructor(private supabaseService: SupabaseService) { }


  async getMeetings(projectId: string, userId: string, accessToken?: string) {
    try {
      const supabase = accessToken
        ? await this.supabaseService.getAuthenticatedClient(accessToken)
        : this.supabaseService.getClient();

      const { data: meetings, error } = await supabase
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
        .eq('project_id', projectId)
        .order('scheduled_for', { ascending: true });

      if (error) {
        return { meetings: [] };
      }

      return { meetings: meetings || [] };
    } catch {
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

    const startIso = createMeetingDto.scheduledFor;
    const endIso =
      createMeetingDto.endTime ||
      new Date(new Date(startIso).getTime() + 60 * 60 * 1000).toISOString();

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
    const meetLink = createMeetingDto.googleMeetUrl?.trim() ?? '';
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

    return { success: true, data: data?.[0] };
  }


  async getMeeting(meetingId: string) {
    const supabase = this.supabaseService.getClient();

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
}
