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
  private accessCache = new Map<string, { expiresAt: number }>();
  private static readonly CACHE_TTL = 30_000;

  constructor(private supabaseService: SupabaseService) { }


  private async verifyProjectAccess(projectId: string, userId: string, _supabase?: Awaited<ReturnType<SupabaseService['getAuthenticatedClient']>>) {
    const cacheKey = `${projectId}:${userId}`;
    const cached = this.accessCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return { role: 'cached' };
    }

    const client = this.supabaseService.getServiceClient();

    const [{ data: project }, { data: member, error }] = await Promise.all([
      client
        .from('projects')
        .select('user_id')
        .eq('id', projectId)
        .single(),
      client
        .from('project_members')
        .select('*')
        .eq('project_id', projectId)
        .eq('user_id', userId)
        .single(),
    ]);

    if (!project) {
      throw new NotFoundException('Project not found');
    }

    const isOwner =
      project.user_id != null &&
      String(project.user_id).toLowerCase().trim() === String(userId).toLowerCase().trim();

    if (!isOwner && (error || !member)) {
      throw new ForbiddenException('You do not have access to this project');
    }

    this.accessCache.set(cacheKey, { expiresAt: Date.now() + StagesService.CACHE_TTL });

    return isOwner ? { role: 'owner' } : member;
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

    // If we're renaming the stage, cards depend on the stage name stored in
    // `videos.status`. We must migrate that string to prevent cards from
    // disappearing immediately after rename.
    const shouldMigrateVideoStatus =
      typeof updateStageDto.name === 'string' &&
      updateStageDto.name.trim().length > 0;

    const { data: existingStage } = shouldMigrateVideoStatus
      ? await supabase
        .from('kanban_stages')
        .select('id, name, board_id')
        .eq('id', stageId)
        .eq('project_id', projectId)
        .maybeSingle()
      : { data: null };

    const oldStageName = existingStage?.name ?? null;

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

    // Migrate card status only after stage update succeeds.
    if (
      shouldMigrateVideoStatus &&
      oldStageName &&
      typeof stage?.name === 'string' &&
      stage.name !== oldStageName
    ) {
      const newStageName = stage.name;
      const query = supabase
        .from('videos')
        .update({ status: newStageName })
        .eq('project_id', projectId)
        .eq('status', oldStageName);

      // Keep board-scoping consistent; for legacy stages, both columns can be NULL.
      if (existingStage?.board_id) {
        await query.eq('board_id', existingStage.board_id);
      } else {
        await query.is('board_id', null);
      }
    }

    return { stage };
  }


  async deleteStage(projectId: string, stageId: string, userId: string) {
    await this.verifyProjectAccess(projectId, userId);
    // Any project member can delete stages (same as create)

    const supabase = this.supabaseService.getServiceClient();

    // Cards are stored with `videos.status` equal to the stage *name*, not the stage id.
    // Guard deletes by checking videos that currently match this stage name.
    const { data: stage } = await supabase
      .from('kanban_stages')
      .select('id, name, board_id')
      .eq('id', stageId)
      .eq('project_id', projectId)
      .maybeSingle();

    const stageName = stage?.name ?? null;
    const shouldScopeToBoard = stage?.board_id ? stage.board_id : null;

    const videosQuery = supabase
      .from('videos')
      .select('id')
      .eq('status', stageName ?? '__missing_stage_name__')
      .limit(1);

    const { data: videos } = shouldScopeToBoard
      ? await videosQuery.eq('board_id', shouldScopeToBoard)
      : await videosQuery.is('board_id', null);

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
