"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.EventsService = void 0;
const common_1 = require("@nestjs/common");
const supabase_service_1 = require("../supabase/supabase.service");
let EventsService = class EventsService {
    constructor(supabaseService) {
        this.supabaseService = supabaseService;
    }
    async getEvents(projectId, userId, accessToken) {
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
        }
        catch {
            return { events: [] };
        }
    }
    async createEvent(projectId, userId, createEventDto, accessToken) {
        const supabase = accessToken
            ? await this.supabaseService.getAuthenticatedClient(accessToken)
            : this.supabaseService.getClient();
        const { data: project, error: projectError } = await supabase
            .from('projects')
            .select('user_id')
            .eq('id', projectId)
            .maybeSingle();
        if (projectError || !project) {
            throw new common_1.ForbiddenException('Project not found');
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
                throw new common_1.ForbiddenException('You do not have access to this project');
            }
        }
        const eventData = {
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
                throw new common_1.ForbiddenException(`Permission denied: ${error.message}`);
            }
            throw new Error(`Failed to create event: ${error.message}`);
        }
        return { success: true, data: data?.[0] };
    }
    async updateEvent(eventId, userId, updateEventDto, accessToken) {
        const supabase = accessToken
            ? await this.supabaseService.getAuthenticatedClient(accessToken)
            : this.supabaseService.getClient();
        const { data: event, error: eventError } = await supabase
            .from('calendar_events')
            .select('user_id')
            .eq('id', eventId)
            .maybeSingle();
        if (eventError || !event) {
            throw new common_1.NotFoundException('Event not found');
        }
        if (event.user_id !== userId) {
            throw new common_1.ForbiddenException('You can only update your own events');
        }
        const updateData = {
            updated_at: new Date().toISOString(),
        };
        if (updateEventDto.title !== undefined)
            updateData.title = updateEventDto.title;
        if (updateEventDto.description !== undefined)
            updateData.description = updateEventDto.description;
        if (updateEventDto.startTime !== undefined)
            updateData.event_date = updateEventDto.startTime;
        if (updateEventDto.endTime !== undefined)
            updateData.end_time = updateEventDto.endTime;
        if (updateEventDto.location !== undefined)
            updateData.location = updateEventDto.location;
        if (updateEventDto.color !== undefined)
            updateData.color = updateEventDto.color;
        if (updateEventDto.allDay !== undefined)
            updateData.all_day = updateEventDto.allDay;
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
    async deleteEvent(eventId, userId, accessToken) {
        const supabase = accessToken
            ? await this.supabaseService.getAuthenticatedClient(accessToken)
            : this.supabaseService.getClient();
        const { data: event, error: eventError } = await supabase
            .from('calendar_events')
            .select('user_id')
            .eq('id', eventId)
            .maybeSingle();
        if (eventError || !event) {
            throw new common_1.NotFoundException('Event not found');
        }
        if (event.user_id !== userId) {
            throw new common_1.ForbiddenException('You can only delete your own events');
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
};
exports.EventsService = EventsService;
exports.EventsService = EventsService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [supabase_service_1.SupabaseService])
], EventsService);
//# sourceMappingURL=events.service.js.map