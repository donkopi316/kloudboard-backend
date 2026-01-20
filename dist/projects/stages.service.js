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
exports.StagesService = void 0;
const common_1 = require("@nestjs/common");
const supabase_service_1 = require("../supabase/supabase.service");
let StagesService = class StagesService {
    constructor(supabaseService) {
        this.supabaseService = supabaseService;
    }
    async verifyProjectAccess(projectId, userId) {
        const supabase = this.supabaseService.getServiceClient();
        const { data: member, error } = await supabase
            .from('project_members')
            .select('*')
            .eq('project_id', projectId)
            .eq('user_id', userId)
            .single();
        if (error || !member) {
            throw new common_1.ForbiddenException('You do not have access to this project');
        }
        return member;
    }
    async getStages(projectId, userId) {
        await this.verifyProjectAccess(projectId, userId);
        const supabase = this.supabaseService.getClient();
        const { data: stages, error } = await supabase
            .from('kanban_stages')
            .select('*')
            .eq('project_id', projectId)
            .order('order_index', { ascending: true });
        if (error) {
            throw new Error('Failed to fetch stages');
        }
        return { stages };
    }
    async createStage(projectId, userId, createStageDto) {
        const member = await this.verifyProjectAccess(projectId, userId);
        if (member.role !== 'admin') {
            throw new common_1.ForbiddenException('Only admins can create stages');
        }
        const supabase = this.supabaseService.getServiceClient();
        const { data: existingStages } = await supabase
            .from('kanban_stages')
            .select('order_index')
            .eq('project_id', projectId)
            .order('order_index', { ascending: false })
            .limit(1);
        const nextOrderIndex = existingStages && existingStages.length > 0
            ? existingStages[0].order_index + 1
            : 1;
        const { data: stage, error } = await supabase
            .from('kanban_stages')
            .insert({
            project_id: projectId,
            name: createStageDto.name,
            color: createStageDto.color || '#6366f1',
            order_index: nextOrderIndex,
        })
            .select()
            .single();
        if (error) {
            console.error('Error creating stage:', error);
            throw new Error('Failed to create stage');
        }
        return { stage };
    }
    async updateStage(projectId, stageId, userId, updateStageDto) {
        const member = await this.verifyProjectAccess(projectId, userId);
        if (member.role !== 'admin') {
            throw new common_1.ForbiddenException('Only admins can update stages');
        }
        const supabase = this.supabaseService.getServiceClient();
        const { data: stage, error } = await supabase
            .from('kanban_stages')
            .update(updateStageDto)
            .eq('id', stageId)
            .eq('project_id', projectId)
            .select()
            .single();
        if (error) {
            console.error('Error updating stage:', error);
            if (error.code === 'PGRST116') {
                throw new common_1.NotFoundException('Stage not found');
            }
            throw new Error('Failed to update stage');
        }
        return { stage };
    }
    async deleteStage(projectId, stageId, userId) {
        const member = await this.verifyProjectAccess(projectId, userId);
        if (member.role !== 'admin') {
            throw new common_1.ForbiddenException('Only admins can delete stages');
        }
        const supabase = this.supabaseService.getServiceClient();
        const { data: videos } = await supabase
            .from('videos')
            .select('id')
            .eq('status', stageId)
            .limit(1);
        if (videos && videos.length > 0) {
            throw new common_1.BadRequestException('Cannot delete stage that has videos. Move or delete videos first.');
        }
        const { error } = await supabase
            .from('kanban_stages')
            .delete()
            .eq('id', stageId)
            .eq('project_id', projectId);
        if (error) {
            console.error('Error deleting stage:', error);
            throw new Error('Failed to delete stage');
        }
        return { success: true };
    }
};
exports.StagesService = StagesService;
exports.StagesService = StagesService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [supabase_service_1.SupabaseService])
], StagesService);
//# sourceMappingURL=stages.service.js.map