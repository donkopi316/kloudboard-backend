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
exports.MemoryService = void 0;
const common_1 = require("@nestjs/common");
const supabase_service_1 = require("../supabase/supabase.service");
let MemoryService = class MemoryService {
    constructor(supabaseService) {
        this.supabaseService = supabaseService;
    }
    async getActiveMemories(userId, accessToken) {
        const supabase = accessToken
            ? await this.supabaseService.getAuthenticatedClient(accessToken)
            : this.supabaseService.getClient();
        const { data, error } = await supabase
            .from('context_items')
            .select('*, projects(name)')
            .eq('status', 'active')
            .order('created_at', { ascending: false });
        if (error) {
            throw new common_1.InternalServerErrorException(`Failed to fetch active memories: ${error.message}`);
        }
        return { memories: data || [] };
    }
    async getPendingMemories(userId, accessToken) {
        const supabase = accessToken
            ? await this.supabaseService.getAuthenticatedClient(accessToken)
            : this.supabaseService.getClient();
        const { data, error } = await supabase
            .from('pending_memories')
            .select('*')
            .order('confidence_score', { ascending: false });
        if (error) {
            throw new common_1.InternalServerErrorException(`Failed to fetch pending memories: ${error.message}`);
        }
        return { memories: data || [] };
    }
    async deleteMemory(memoryId, userId, accessToken) {
        const supabase = accessToken
            ? await this.supabaseService.getAuthenticatedClient(accessToken)
            : this.supabaseService.getClient();
        const { data: memory, error: fetchError } = await supabase
            .from('context_items')
            .select('project_id')
            .eq('id', memoryId)
            .single();
        if (fetchError || !memory) {
            throw new common_1.NotFoundException('Memory not found');
        }
        const { error } = await supabase
            .from('context_items')
            .delete()
            .eq('id', memoryId);
        if (error) {
            throw new common_1.InternalServerErrorException(`Failed to delete memory: ${error.message}`);
        }
        return { success: true };
    }
    async approveMemory(memoryId, userId, accessToken) {
        const supabase = accessToken
            ? await this.supabaseService.getAuthenticatedClient(accessToken)
            : this.supabaseService.getClient();
        const { data: pendingMemory, error: fetchError } = await supabase
            .from('pending_memories')
            .select('*')
            .eq('id', memoryId)
            .single();
        if (fetchError || !pendingMemory) {
            throw new common_1.NotFoundException('Pending memory not found');
        }
        await this.verifyProjectAccess(pendingMemory.project_id, userId, supabase);
        const { error: insertError } = await supabase
            .from('context_items')
            .insert({
            project_id: pendingMemory.project_id,
            type: pendingMemory.type,
            title: pendingMemory.title,
            content: pendingMemory.content,
            source: 'auto_learned',
            confidence_score: pendingMemory.confidence_score,
            source_script_id: pendingMemory.source_script_id,
            status: 'active',
            relevance_tags: pendingMemory.relevance_tags || [],
        });
        if (insertError) {
            throw new common_1.InternalServerErrorException(`Failed to approve memory: ${insertError.message}`);
        }
        const { error: deleteError } = await supabase
            .from('pending_memories')
            .delete()
            .eq('id', memoryId);
        return { success: true };
    }
    async rejectMemory(memoryId, userId, accessToken) {
        const supabase = accessToken
            ? await this.supabaseService.getAuthenticatedClient(accessToken)
            : this.supabaseService.getClient();
        const { data: pendingMemory, error: fetchError } = await supabase
            .from('pending_memories')
            .select('project_id')
            .eq('id', memoryId)
            .single();
        if (fetchError || !pendingMemory) {
            throw new common_1.NotFoundException('Pending memory not found');
        }
        await this.verifyProjectAccess(pendingMemory.project_id, userId, supabase);
        const { error } = await supabase
            .from('pending_memories')
            .delete()
            .eq('id', memoryId);
        if (error) {
            throw new common_1.InternalServerErrorException(`Failed to reject memory: ${error.message}`);
        }
        return { success: true };
    }
    async approveAllMemories(projectId, userId, accessToken) {
        const supabase = accessToken
            ? await this.supabaseService.getAuthenticatedClient(accessToken)
            : this.supabaseService.getClient();
        await this.verifyProjectAccess(projectId, userId, supabase);
        const { data: pendingMemories, error: fetchError } = await supabase
            .from('pending_memories')
            .select('*')
            .eq('project_id', projectId);
        if (fetchError) {
            throw new common_1.InternalServerErrorException(`Failed to fetch pending memories: ${fetchError.message}`);
        }
        if (!pendingMemories || pendingMemories.length === 0) {
            return { success: true, approved: 0 };
        }
        const contextItems = pendingMemories.map(pm => ({
            project_id: pm.project_id,
            type: pm.type,
            title: pm.title,
            content: pm.content,
            source: 'auto_learned',
            confidence_score: pm.confidence_score,
            source_script_id: pm.source_script_id,
            status: 'active',
            relevance_tags: pm.relevance_tags || [],
        }));
        const { error: insertError } = await supabase
            .from('context_items')
            .insert(contextItems);
        if (insertError) {
            throw new common_1.InternalServerErrorException(`Failed to approve memories: ${insertError.message}`);
        }
        const memoryIds = pendingMemories.map(pm => pm.id);
        const { error: deleteError } = await supabase
            .from('pending_memories')
            .delete()
            .in('id', memoryIds);
        return { success: true, approved: pendingMemories.length };
    }
    async verifyProjectAccess(projectId, userId, supabase) {
        const { data: project, error: projectError } = await supabase
            .from('projects')
            .select('user_id')
            .eq('id', projectId)
            .single();
        if (projectError || !project) {
            throw new common_1.NotFoundException('Project not found');
        }
        const isOwner = project.user_id === userId;
        if (isOwner) {
            return;
        }
        const { data: member, error: memberError } = await supabase
            .from('project_members')
            .select('*')
            .eq('project_id', projectId)
            .eq('user_id', userId)
            .single();
        if (memberError || !member) {
            throw new common_1.ForbiddenException('You do not have access to this project');
        }
    }
};
exports.MemoryService = MemoryService;
exports.MemoryService = MemoryService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [supabase_service_1.SupabaseService])
], MemoryService);
//# sourceMappingURL=memory.service.js.map