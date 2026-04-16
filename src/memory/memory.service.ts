import { Injectable, NotFoundException, InternalServerErrorException, ForbiddenException } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';

@Injectable()
export class MemoryService {
  constructor(private supabaseService: SupabaseService) { }


  async getActiveMemories(userId: string, accessToken?: string) {
    const supabase = accessToken
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    const { data, error } = await supabase
      .from('context_items')
      .select('*, projects(name)')
      .eq('status', 'active')
      .order('created_at', { ascending: false });

    if (error) {
      throw new InternalServerErrorException(`Failed to fetch active memories: ${error.message}`);
    }

    return { memories: data || [] };
  }


  async getPendingMemories(userId: string, accessToken?: string) {
    const supabase = accessToken
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    const { data, error } = await supabase
      .from('pending_memories')
      .select('*')
      .order('confidence_score', { ascending: false });

    if (error) {
      throw new InternalServerErrorException(`Failed to fetch pending memories: ${error.message}`);
    }

    return { memories: data || [] };
  }


  async deleteMemory(memoryId: string, userId: string, accessToken?: string) {
    const supabase = accessToken
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    const { data: memory, error: fetchError } = await supabase
      .from('context_items')
      .select('project_id')
      .eq('id', memoryId)
      .single();

    if (fetchError || !memory) {
      throw new NotFoundException('Memory not found');
    }

    const { error } = await supabase
      .from('context_items')
      .delete()
      .eq('id', memoryId);

    if (error) {
      throw new InternalServerErrorException(`Failed to delete memory: ${error.message}`);
    }

    return { success: true };
  }


  async approveMemory(memoryId: string, userId: string, accessToken?: string) {
    const supabase = accessToken
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    const { data: pendingMemory, error: fetchError } = await supabase
      .from('pending_memories')
      .select('*')
      .eq('id', memoryId)
      .single();

    if (fetchError || !pendingMemory) {
      throw new NotFoundException('Pending memory not found');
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
      throw new InternalServerErrorException(`Failed to approve memory: ${insertError.message}`);
    }

    const { error: deleteError } = await supabase
      .from('pending_memories')
      .delete()
      .eq('id', memoryId);

    if (deleteError) {
      throw new InternalServerErrorException(`Failed to clear pending memory: ${deleteError.message}`);
    }

    return { success: true };
  }


  async rejectMemory(memoryId: string, userId: string, accessToken?: string) {
    const supabase = accessToken
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    const { data: pendingMemory, error: fetchError } = await supabase
      .from('pending_memories')
      .select('project_id')
      .eq('id', memoryId)
      .single();

    if (fetchError || !pendingMemory) {
      throw new NotFoundException('Pending memory not found');
    }

    await this.verifyProjectAccess(pendingMemory.project_id, userId, supabase);

    const { error } = await supabase
      .from('pending_memories')
      .delete()
      .eq('id', memoryId);

    if (error) {
      throw new InternalServerErrorException(`Failed to reject memory: ${error.message}`);
    }

    return { success: true };
  }


  async approveAllMemories(projectId: string, userId: string, accessToken?: string) {
    const supabase = accessToken
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    await this.verifyProjectAccess(projectId, userId, supabase);

    const { data: pendingMemories, error: fetchError } = await supabase
      .from('pending_memories')
      .select('*')
      .eq('project_id', projectId);

    if (fetchError) {
      throw new InternalServerErrorException(`Failed to fetch pending memories: ${fetchError.message}`);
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
      throw new InternalServerErrorException(`Failed to approve memories: ${insertError.message}`);
    }

    const memoryIds = pendingMemories.map(pm => pm.id);
    const { error: deleteError } = await supabase
      .from('pending_memories')
      .delete()
      .in('id', memoryIds);

    if (deleteError) {
      throw new InternalServerErrorException(`Failed to clear pending memories: ${deleteError.message}`);
    }

    return { success: true, approved: pendingMemories.length };
  }


  private async verifyProjectAccess(projectId: string, userId: string, supabase: any) {
    const { data: project, error: projectError } = await supabase
      .from('projects')
      .select('user_id')
      .eq('id', projectId)
      .single();

    if (projectError || !project) {
      throw new NotFoundException('Project not found');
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
      throw new ForbiddenException('You do not have access to this project');
    }
  }
}
