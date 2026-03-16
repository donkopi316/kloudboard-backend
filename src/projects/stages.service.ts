import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { CreateStageDto } from './dto/create-stage.dto';
import { UpdateStageDto } from './dto/update-stage.dto';

@Injectable()
export class StagesService {
  constructor(private supabaseService: SupabaseService) { }


  private async verifyProjectAccess(projectId: string, userId: string, _supabase?: Awaited<ReturnType<SupabaseService['getAuthenticatedClient']>>) {
    // Always use service client for access check so RLS does not block valid members
    const client = this.supabaseService.getServiceClient();

    const { data: project } = await client
      .from('projects')
      .select('user_id')
      .eq('id', projectId)
      .single();

    if (!project) {
      throw new NotFoundException('Project not found');
    }

    const isOwner =
      project.user_id != null &&
      String(project.user_id).toLowerCase().trim() === String(userId).toLowerCase().trim();
    if (isOwner) {
      return { role: 'owner' };
    }

    const { data: member, error } = await client
      .from('project_members')
      .select('*')
      .eq('project_id', projectId)
      .eq('user_id', userId)
      .single();

    if (error || !member) {
      throw new ForbiddenException('You do not have access to this project');
    }

    return member;
  }


  async getStages(
    projectId: string,
    userId: string,
    _accessToken?: string,
    boardId?: string,
  ) {
    await this.verifyProjectAccess(projectId, userId);
    const supabase = this.supabaseService.getServiceClient();

    let query = supabase
      .from('kanban_stages')
      .select('*')
      .eq('project_id', projectId);

    if (boardId != null && boardId.trim() !== '') {
      query = query.eq('board_id', boardId.trim());
    }

    const { data: stages, error } = await query.order('order_index', { ascending: true });

    if (error) {
      throw new Error('Failed to fetch stages');
    }

    return { stages: stages ?? [] };
  }


  async createStage(
    projectId: string,
    userId: string,
    createStageDto: CreateStageDto,
  ) {
    await this.verifyProjectAccess(projectId, userId);
    // Any project member (owner or in project_members) can create stages so "Create first column" works for the project creator

    const supabase = this.supabaseService.getServiceClient();

    const { data: existingStages } = await supabase
      .from('kanban_stages')
      .select('order_index')
      .eq('project_id', projectId)
      .eq('board_id', createStageDto.board_id ?? null)
      .order('order_index', { ascending: false })
      .limit(1);

    const nextOrderIndex =
      existingStages && existingStages.length > 0
        ? existingStages[0].order_index + 1
        : 1;

    const insertPayload: Record<string, unknown> = {
      project_id: projectId,
      name: createStageDto.name,
      color: createStageDto.color || '#6366f1',
      order_index: nextOrderIndex,
    };

    if (createStageDto.board_id) {
      insertPayload.board_id = createStageDto.board_id;
    }

    const { data: stage, error } = await supabase
      .from('kanban_stages')
      .insert(insertPayload)
      .select()
      .single();

    if (error) {
      console.error('Error creating stage:', error);
      throw new Error('Failed to create stage');
    }

    return { stage };
  }


  async updateStage(
    projectId: string,
    stageId: string,
    userId: string,
    updateStageDto: UpdateStageDto,
  ) {
    await this.verifyProjectAccess(projectId, userId);
    // Any project member can update stages (same as create)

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
        throw new NotFoundException('Stage not found');
      }
      throw new Error('Failed to update stage');
    }

    return { stage };
  }


  async deleteStage(projectId: string, stageId: string, userId: string) {
    await this.verifyProjectAccess(projectId, userId);
    // Any project member can delete stages (same as create)

    const supabase = this.supabaseService.getServiceClient();

    const { data: videos } = await supabase
      .from('videos')
      .select('id')
      .eq('status', stageId)
      .limit(1);

    if (videos && videos.length > 0) {
      throw new BadRequestException(
        'Cannot delete stage that has videos. Move or delete videos first.',
      );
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
}
