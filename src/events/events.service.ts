import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { CreateEventDto } from './dto/create-event.dto';
import { UpdateEventDto } from './dto/update-event.dto';
import {
  expandRecurringSeries,
  parseSeriesIdFromVirtualId,
  type RecurrenceRule,
} from '../common/recurrence-utils';

@Injectable()
export class EventsService {
  constructor(private supabaseService: SupabaseService) { }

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

  /**
   * Validate/sanitize recurrence lists coming from the client.
   * We keep this local to avoid exporting more helpers.
   */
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

  async getEvents(projectId: string, userId: string, accessToken?: string, fromDate?: string, toDate?: string) {
    try {
      const supabase = accessToken
        ? await this.supabaseService.getAuthenticatedClient(accessToken)
        : this.supabaseService.getClient();

      let query = supabase
        .from('calendar_events')
        .select('*')
        .eq('project_id', projectId);

      if (fromDate && toDate) {
        query = query.or(`is_recurring.eq.true,and(event_date.gte.${fromDate},event_date.lte.${toDate})`);
      }

      const { data: events, error } = await query
        .order('event_date', { ascending: true });

      if (error) {
        return { events: [] };
      }

      const now = new Date();
      const horizonStart = fromDate ? new Date(fromDate) : new Date(now.getTime() - 6 * 30 * 24 * 60 * 60 * 1000);
      const horizonEnd = toDate ? new Date(toDate) : new Date(now.getTime() + 12 * 30 * 24 * 60 * 60 * 1000);

      const expanded: any[] = [];
      for (const row of events || []) {
        const isRecurring = Boolean((row as any).is_recurring);
        const rawRule = (row as any).recurrence_rule;
        const recurrenceRule = isRecurring ? this.normalizeRecurrenceRule(rawRule) : null;

        if (recurrenceRule && (row as any).event_date && (row as any).end_time) {
          const occurrences = expandRecurringSeries({
            seriesId: String((row as any).id),
            recurrenceRule,
            startIso: String((row as any).event_date),
            endIso: String((row as any).end_time),
            horizonStart,
            horizonEnd,
          });

          expanded.push(
            ...occurrences.map((o) => ({
              ...row,
              id: o.id,
              event_date: o.startIso,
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
      expanded.sort((a, b) => {
        const ad = new Date(a.event_date ?? a.start_time ?? a.due_date ?? 0).getTime();
        const bd = new Date(b.event_date ?? b.start_time ?? b.due_date ?? 0).getTime();
        return ad - bd;
      });

      return { events: expanded };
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

    if (createEventDto.recurrence !== undefined) {
      if (createEventDto.recurrence.enabled) {
        const recurrenceRule = this.normalizeRecurrenceRule(createEventDto.recurrence);
        if (!recurrenceRule) {
          throw new BadRequestException('Invalid recurrence rule');
        }
        eventData.is_recurring = true;
        eventData.recurrence_rule = recurrenceRule;
      } else {
        eventData.is_recurring = false;
        eventData.recurrence_rule = null;
      }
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
    const seriesEventId = parseSeriesIdFromVirtualId(eventId);
    const supabase = accessToken
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    const { data: event, error: eventError } = await supabase
      .from('calendar_events')
      .select('user_id, project_id')
      .eq('id', seriesEventId)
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

    if (updateEventDto.recurrence !== undefined) {
      if (updateEventDto.recurrence.enabled) {
        const recurrenceRule = this.normalizeRecurrenceRule(updateEventDto.recurrence);
        if (!recurrenceRule) {
          throw new BadRequestException('Invalid recurrence rule');
        }
        updateData.is_recurring = true;
        updateData.recurrence_rule = recurrenceRule;
      } else {
        updateData.is_recurring = false;
        updateData.recurrence_rule = null;
      }
    }

    const { data, error } = await supabase
      .from('calendar_events')
      .update(updateData)
      .eq('id', seriesEventId)
      .select();

    if (error) {
      throw new Error(`Failed to update event: ${error.message}`);
    }

    return { success: true, data: data?.[0] };
  }


  async deleteEvent(eventId: string, userId: string, accessToken?: string) {
    const seriesEventId = parseSeriesIdFromVirtualId(eventId);
    const supabase = accessToken
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    const { data: event, error: eventError } = await supabase
      .from('calendar_events')
      .select('user_id, project_id')
      .eq('id', seriesEventId)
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
      .eq('id', seriesEventId);

    if (error) {
      throw new Error(`Failed to delete event: ${error.message}`);
    }

    return { success: true };
  }
}
