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
exports.MeetingsService = void 0;
const common_1 = require("@nestjs/common");
const supabase_service_1 = require("../supabase/supabase.service");
let MeetingsService = class MeetingsService {
    constructor(supabaseService) {
        this.supabaseService = supabaseService;
    }
    async getMeetings(projectId, userId, accessToken) {
        try {
            const supabase = accessToken
                ? await this.supabaseService.getAuthenticatedClient(accessToken)
                : this.supabaseService.getClient();
            const { data: meetings, error } = await supabase
                .from('meetings')
                .select(`
          *,
          attendees:meeting_attendees(
            id,
            user_id,
            status
          )
        `)
                .eq('project_id', projectId)
                .order('scheduled_for', { ascending: true });
            if (error) {
                return { meetings: [] };
            }
            return { meetings: meetings || [] };
        }
        catch {
            return { meetings: [] };
        }
    }
    async createMeeting(projectId, userId, createMeetingDto) {
        const supabase = this.supabaseService.getClient();
        const { data: member, error: memberError } = await supabase
            .from('project_members')
            .select('role')
            .eq('project_id', projectId)
            .eq('user_id', userId)
            .single();
        if (memberError || !member) {
            throw new common_1.ForbiddenException('You do not have access to this project');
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
    async getMeeting(meetingId) {
        const supabase = this.supabaseService.getClient();
        const { data: meeting, error } = await supabase
            .from('meetings')
            .select(`
        *,
        attendees:meeting_attendees(
          id,
          user_id,
          status
        )
      `)
            .eq('id', meetingId)
            .single();
        if (error || !meeting) {
            throw new common_1.NotFoundException('Meeting not found');
        }
        return { meeting };
    }
};
exports.MeetingsService = MeetingsService;
exports.MeetingsService = MeetingsService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [supabase_service_1.SupabaseService])
], MeetingsService);
//# sourceMappingURL=meetings.service.js.map