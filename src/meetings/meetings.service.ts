import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { CreateMeetingDto } from './dto/create-meeting.dto';

@Injectable()
export class MeetingsService {
  constructor(private supabaseService: SupabaseService) {}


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
    const supabase = this.supabaseService.getClient();

    const { data: member, error: memberError } = await supabase
      .from('project_members')
      .select('role')
      .eq('project_id', projectId)
      .eq('user_id', userId)
      .single();

    if (memberError || !member) {
      throw new ForbiddenException('You do not have access to this project');
    }

    const { data, error } = await supabase
      .from('meetings')
      .insert({
        project_id: projectId,
        organizer_id: userId,
        title: createMeetingDto.title,
        description: createMeetingDto.description,
        scheduled_for: createMeetingDto.scheduledFor,
        google_meet_url: createMeetingDto.googleMeetUrl,
        created_at: new Date().toISOString(),
      })
      .select();

    if (error) {
      throw new Error(`Failed to create meeting: ${error.message}`);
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
