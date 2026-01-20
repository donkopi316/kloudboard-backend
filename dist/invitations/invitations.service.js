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
exports.InvitationsService = void 0;
const common_1 = require("@nestjs/common");
const supabase_service_1 = require("../supabase/supabase.service");
let InvitationsService = class InvitationsService {
    constructor(supabaseService) {
        this.supabaseService = supabaseService;
    }
    async getPendingInvitations(userId) {
        const supabase = this.supabaseService.getClient();
        const { data: invitations, error } = await supabase
            .from('project_invitations')
            .select(`
        *,
        project:projects(id, name)
      `)
            .eq('email', userId)
            .eq('status', 'pending')
            .order('created_at', { ascending: false });
        if (error) {
            throw new Error(`Failed to fetch invitations: ${error.message}`);
        }
        return { invitations: invitations || [] };
    }
    async acceptInvitation(invitationId, userId) {
        const supabase = this.supabaseService.getClient();
        const { data: invitation, error: invError } = await supabase
            .from('project_invitations')
            .select('*')
            .eq('id', invitationId)
            .single();
        if (invError || !invitation) {
            throw new common_1.NotFoundException('Invitation not found');
        }
        if (invitation.expires_at &&
            new Date(invitation.expires_at) < new Date()) {
            throw new common_1.BadRequestException('Invitation has expired');
        }
        if (invitation.status !== 'pending') {
            throw new common_1.BadRequestException('Invitation has already been processed');
        }
        const { data, error } = await supabase
            .from('project_invitations')
            .update({
            status: 'accepted',
            responded_at: new Date().toISOString(),
        })
            .eq('id', invitationId)
            .select();
        if (error) {
            throw new Error(`Failed to accept invitation: ${error.message}`);
        }
        const { error: teamError } = await supabase
            .from('project_team_members')
            .insert({
            project_id: invitation.project_id,
            user_id: userId,
            role: invitation.role || 'member',
            created_at: new Date().toISOString(),
        });
        if (teamError) {
            throw new Error(`Failed to add team member: ${teamError.message}`);
        }
        return { success: true, data: data?.[0] };
    }
    async declineInvitation(invitationId, userId) {
        const supabase = this.supabaseService.getClient();
        const { data: invitation, error: invError } = await supabase
            .from('project_invitations')
            .select('*')
            .eq('id', invitationId)
            .single();
        if (invError || !invitation) {
            throw new common_1.NotFoundException('Invitation not found');
        }
        if (invitation.status !== 'pending') {
            throw new common_1.BadRequestException('Invitation has already been processed');
        }
        const { data, error } = await supabase
            .from('project_invitations')
            .update({
            status: 'declined',
            responded_at: new Date().toISOString(),
        })
            .eq('id', invitationId)
            .select();
        if (error) {
            throw new Error(`Failed to decline invitation: ${error.message}`);
        }
        return { success: true, data: data?.[0] };
    }
};
exports.InvitationsService = InvitationsService;
exports.InvitationsService = InvitationsService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [supabase_service_1.SupabaseService])
], InvitationsService);
//# sourceMappingURL=invitations.service.js.map