import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { CreateEventDto } from './dto/create-event.dto';
import { UpdateEventDto } from './dto/update-event.dto';

@Injectable()
export class EventsService {
  constructor(private supabaseService: SupabaseService) { }

  /** Returns true if user is owner or has the given permission in project_members.permissions. */
  private async hasCalendarPermission(
    projectId: string,
    userId: string,
    permission: 'calendar_create_events' | 'calendar_edit_events' | 'calendar_delete_events',
  ): Promise<boolean> {
    const admin = this.supabaseService.getServiceClient();
    const { data: project } = await admin
      .from('projects')
      .select('user_id')
      .eq('id', projectId)
      .maybeSingle();
    if (!project) return false;
    if (project.user_id === userId) return true;
    const { data: member } = await admin
      .from('project_members')
      .select('permissions')
      .eq('project_id', projectId)
      .eq('user_id', userId)
      .maybeSingle();
    const perms = member?.permissions as Record<string, boolean> | null;
    return perms?.[permission] === true;
  }

  async getEvents(projectId: string, userId: string, accessToken?: string) {
    try {
      const supabase = accessToken
        ? await this.supabaseService.getAuthenticatedClient(accessToken)
        : this.supabaseService.getClient();

      const { data: events, error } = await supabase
        .from('calendar_events')
        .select('*')
        .eq('project_id', projectId)
        .order('event_date', { ascending: true });

      if (error) {
        return { events: [] };
      }

      return { events: events || [] };
    } catch {
      return { events: [] };
    }
  }


  async createEvent(
    projectId: string,
    userId: string,
    createEventDto: CreateEventDto,
    accessToken?: string,
  ) {
    // Use service role for access check so RLS does not block valid members
    const admin = this.supabaseService.getServiceClient();
    const { data: project, error: projectError } = await admin
      .from('projects')
      .select('user_id')
      .eq('id', projectId)
      .maybeSingle();

    if (projectError || !project) {
      throw new ForbiddenException('Project not found');
    }

    const isOwner = project.user_id === userId;

    if (!isOwner) {
      const { data: member, error: memberError } = await admin
        .from('project_members')
        .select('role, permissions')
        .eq('project_id', projectId)
        .eq('user_id', userId)
        .maybeSingle();

      if (memberError || !member) {
        throw new ForbiddenException('You do not have access to this project');
      }
      const perms = (member as { permissions?: Record<string, boolean> }).permissions;
      if (perms?.calendar_create_events !== true) {
        throw new ForbiddenException('You do not have permission to create calendar events');
      }
    }

    const supabase = accessToken
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    const eventData: any = {
      project_id: projectId,
      user_id: userId,
      title: createEventDto.title,
      description: createEventDto.description || null,
      event_date: createEventDto.startTime,
      end_time: createEventDto.endTime,
      created_at: new Date().toISOString(),
      color: createEventDto.color && createEventDto.color.trim() ? createEventDto.color.trim() : '#3b82f6',
      all_day: createEventDto.allDay || false,
    };

    if (createEventDto.location) {
      eventData.location = createEventDto.location;
    }

    const { data, error } = await supabase
      .from('calendar_events')
      .insert(eventData)
      .select();

    if (error) {
      if (error.code === '42501' || error.message?.includes('permission') || error.message?.includes('policy')) {
        throw new ForbiddenException(`Permission denied: ${error.message}`);
      }
      throw new Error(`Failed to create event: ${error.message}`);
    }

    return { success: true, data: data?.[0] };
  }


  async updateEvent(
    eventId: string,
    userId: string,
    updateEventDto: UpdateEventDto,
    accessToken?: string,
  ) {
    const supabase = accessToken
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    const { data: event, error: eventError } = await supabase
      .from('calendar_events')
      .select('user_id, project_id')
      .eq('id', eventId)
      .maybeSingle();

    if (eventError || !event) {
      throw new NotFoundException('Event not found');
    }

    if (event.user_id !== userId) {
      throw new ForbiddenException('You can only update your own events');
    }

    const projectId = (event as { project_id?: string }).project_id;
    if (projectId && !(await this.hasCalendarPermission(projectId, userId, 'calendar_edit_events'))) {
      throw new ForbiddenException('You do not have permission to edit calendar events');
    }

    const updateData: any = {
      updated_at: new Date().toISOString(),
    };

    if (updateEventDto.title !== undefined) updateData.title = updateEventDto.title;
    if (updateEventDto.description !== undefined) updateData.description = updateEventDto.description;
    if (updateEventDto.startTime !== undefined) updateData.event_date = updateEventDto.startTime;
    if (updateEventDto.endTime !== undefined) updateData.end_time = updateEventDto.endTime;
    if (updateEventDto.location !== undefined) updateData.location = updateEventDto.location;
    if (updateEventDto.color !== undefined) updateData.color = updateEventDto.color;
    if (updateEventDto.allDay !== undefined) updateData.all_day = updateEventDto.allDay;

    const { data, error } = await supabase
      .from('calendar_events')
      .update(updateData)
      .eq('id', eventId)
      .select();

    if (error) {
      throw new Error(`Failed to update event: ${error.message}`);
    }

    return { success: true, data: data?.[0] };
  }


  async deleteEvent(eventId: string, userId: string, accessToken?: string) {
    const supabase = accessToken
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    const { data: event, error: eventError } = await supabase
      .from('calendar_events')
      .select('user_id, project_id')
      .eq('id', eventId)
      .maybeSingle();

    if (eventError || !event) {
      throw new NotFoundException('Event not found');
    }

    if (event.user_id !== userId) {
      throw new ForbiddenException('You can only delete your own events');
    }

    const projectId = (event as { project_id?: string }).project_id;
    if (projectId && !(await this.hasCalendarPermission(projectId, userId, 'calendar_delete_events'))) {
      throw new ForbiddenException('You do not have permission to delete calendar events');
    }

    const { error } = await supabase
      .from('calendar_events')
      .delete()
      .eq('id', eventId);

    if (error) {
      throw new Error(`Failed to delete event: ${error.message}`);
    }

    return { success: true };
  }
}
