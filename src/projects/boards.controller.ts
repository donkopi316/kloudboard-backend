import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  UseGuards,
  Request,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { SupabaseService } from '../supabase/supabase.service';
import { StagesService } from './stages.service';
import { ProjectsService } from './projects.service';
import { CreateStageDto } from './dto/create-stage.dto';
import { UpdateStageDto } from './dto/update-stage.dto';
import { extractAccessToken } from '../common/utils/request.util';

@Controller('api/projects/:projectId/boards')
@UseGuards(SupabaseAuthGuard)
export class BoardsController {
  constructor(
    private readonly supabaseService: SupabaseService,
    private readonly stagesService: StagesService,
    private readonly projectsService: ProjectsService,
  ) { }

  @Get()
  async getBoards(
    @Param('projectId') projectId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.projectsService.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { data: boards, error } = await service
      .from('boards')
      .select('id, project_id, name, description, color, image_url, emoji, order_index, created_at, updated_at')
      .eq('project_id', projectId)
      .order('order_index', { ascending: true });
    if (error) return { boards: [] };
    return { boards: boards || [] };
  }

  @Post()
  async createBoard(
    @Param('projectId') projectId: string,
    @Request() req: any,
    @Body() body: { name?: string; description?: string; color?: string; image_url?: string; emoji?: string },
  ) {
    const accessToken = extractAccessToken(req);
    await this.projectsService.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { data: maxOrder } = await service.from('boards').select('order_index').eq('project_id', projectId).order('order_index', { ascending: false }).limit(1).maybeSingle();
    const order_index = (maxOrder?.order_index ?? -1) + 1;
    const insertData: Record<string, unknown> = {
      project_id: projectId,
      name: body.name?.trim() || 'New Board',
      order_index,
    };
    if (typeof body.description === 'string' && body.description.trim()) {
      insertData.description = body.description.trim();
    }
    if (typeof body.color === 'string' && body.color.trim()) {
      insertData.color = body.color.trim();
    }
    if (typeof body.image_url === 'string' && body.image_url.trim()) {
      insertData.image_url = body.image_url.trim();
    }
    if (typeof body.emoji === 'string' && body.emoji.trim()) {
      insertData.emoji = body.emoji.trim();
    }
    const { data: board, error } = await service
      .from('boards')
      .insert(insertData)
      .select()
      .single();
    if (error) throw new HttpException(error.message || 'Failed to create board', HttpStatus.INTERNAL_SERVER_ERROR);
    return { board };
  }

  @Get(':boardId/stages')
  async getBoardStages(
    @Param('projectId') projectId: string,
    @Param('boardId') boardId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.projectsService.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { data: board, error: boardError } = await service
      .from('boards')
      .select('id')
      .eq('id', boardId)
      .eq('project_id', projectId)
      .maybeSingle();
    if (boardError || !board) {
      throw new HttpException('Board not found', HttpStatus.NOT_FOUND);
    }
    return this.stagesService.getStages(projectId, req.user.userId, accessToken);
  }

  @Post(':boardId/stages')
  async createBoardStage(
    @Param('projectId') projectId: string,
    @Param('boardId') boardId: string,
    @Request() req: any,
    @Body() createStageDto: CreateStageDto,
  ) {
    const accessToken = extractAccessToken(req);
    await this.projectsService.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { data: board, error: boardError } = await service
      .from('boards')
      .select('id')
      .eq('id', boardId)
      .eq('project_id', projectId)
      .maybeSingle();
    if (boardError || !board) {
      throw new HttpException('Board not found', HttpStatus.NOT_FOUND);
    }
    return this.stagesService.createStage(projectId, req.user.userId, createStageDto);
  }

  @Patch(':boardId/stages/:stageId')
  async updateBoardStage(
    @Param('projectId') projectId: string,
    @Param('boardId') boardId: string,
    @Param('stageId') stageId: string,
    @Request() req: any,
    @Body() updateStageDto: UpdateStageDto,
  ) {
    const accessToken = extractAccessToken(req);
    await this.projectsService.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { data: board, error: boardError } = await service
      .from('boards')
      .select('id')
      .eq('id', boardId)
      .eq('project_id', projectId)
      .maybeSingle();
    if (boardError || !board) {
      throw new HttpException('Board not found', HttpStatus.NOT_FOUND);
    }
    return this.stagesService.updateStage(projectId, stageId, req.user.userId, updateStageDto);
  }

  @Delete(':boardId/stages/:stageId')
  async deleteBoardStage(
    @Param('projectId') projectId: string,
    @Param('boardId') boardId: string,
    @Param('stageId') stageId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.projectsService.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { data: board, error: boardError } = await service
      .from('boards')
      .select('id')
      .eq('id', boardId)
      .eq('project_id', projectId)
      .maybeSingle();
    if (boardError || !board) {
      throw new HttpException('Board not found', HttpStatus.NOT_FOUND);
    }
    return this.stagesService.deleteStage(projectId, stageId, req.user.userId);
  }

  @Get(':boardId/videos')
  async getBoardVideos(
    @Param('projectId') projectId: string,
    @Param('boardId') boardId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.projectsService.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { data: board, error: boardError } = await service
      .from('boards')
      .select('id')
      .eq('id', boardId)
      .eq('project_id', projectId)
      .maybeSingle();
    if (boardError || !board) {
      throw new HttpException('Board not found', HttpStatus.NOT_FOUND);
    }
    return this.projectsService.getVideos(projectId, req.user.userId, accessToken);
  }

  @Patch(':boardId')
  async updateBoard(
    @Param('projectId') projectId: string,
    @Param('boardId') boardId: string,
    @Request() req: any,
    @Body() body: { name?: string; order_index?: number; color?: string | null; image_url?: string | null; emoji?: string | null },
  ) {
    const accessToken = extractAccessToken(req);
    await this.projectsService.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const updates: Record<string, unknown> = {};
    if (typeof body.name === 'string') updates.name = body.name.trim();
    if (typeof body.order_index === 'number') updates.order_index = body.order_index;
    if (body && 'color' in body) {
      if (typeof body.color === 'string' && body.color.trim()) {
        updates.color = body.color.trim();
      } else if (body.color === null) {
        updates.color = null;
      }
    }
    if (body && 'image_url' in body) {
      if (typeof body.image_url === 'string' && body.image_url.trim()) {
        updates.image_url = body.image_url.trim();
      } else if (body.image_url === null) {
        updates.image_url = null;
      }
    }
    if (body && 'emoji' in body) {
      if (typeof body.emoji === 'string' && body.emoji.trim()) {
        updates.emoji = body.emoji.trim();
      } else if (body.emoji === null) {
        updates.emoji = null;
      }
    }
    if (Object.keys(updates).length === 0) throw new HttpException('No valid fields to update', HttpStatus.BAD_REQUEST);
    const { data: board, error } = await service
      .from('boards')
      .update(updates)
      .eq('id', boardId)
      .eq('project_id', projectId)
      .select()
      .single();
    if (error) throw new HttpException(error.message || 'Failed to update board', HttpStatus.INTERNAL_SERVER_ERROR);
    return { board };
  }

  @Delete(':boardId')
  async deleteBoard(
    @Param('projectId') projectId: string,
    @Param('boardId') boardId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.projectsService.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();

    // Clean up related data first to avoid foreign key issues on older schemas
    // where ON DELETE CASCADE / SET NULL may not be fully configured.
    const { error: stagesError } = await service
      .from('kanban_stages')
      .delete()
      .eq('project_id', projectId)
      .eq('board_id', boardId);
    if (stagesError) {
      // Log the underlying error for easier debugging while returning a generic message
      // eslint-disable-next-line no-console
      console.error('[BoardsController] Failed to delete kanban_stages for board', {
        projectId,
        boardId,
        error: stagesError,
      });
      throw new HttpException(
        stagesError.message || 'Failed to delete board stages. Ensure kanban migrations are applied.',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    const { error: checklistError } = await service
      .from('video_checklist_items')
      .delete()
      .eq('video_id', boardId as any)
      .limit(0); // no-op for schemas without this relation; avoid scan
    if (checklistError && checklistError.code !== '42P01') {
      // 42P01 = relation does not exist – safe to ignore if table is missing
      // eslint-disable-next-line no-console
      console.error('[BoardsController] Failed to delete checklist items for board', {
        projectId,
        boardId,
        error: checklistError,
      });
    }

    // Unlink videos from this board instead of deleting them
    const { error: videosError } = await service
      .from('videos')
      .update({ board_id: null })
      .eq('project_id', projectId)
      .eq('board_id', boardId);
    if (videosError) {
      // eslint-disable-next-line no-console
      console.error('[BoardsController] Failed to unlink videos for board', {
        projectId,
        boardId,
        error: videosError,
      });
      throw new HttpException(
        videosError.message || 'Failed to unlink cards from board before deletion.',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    // Remove board members explicitly (even though FK is ON DELETE CASCADE in latest schema)
    const { error: membersError } = await service
      .from('board_members')
      .delete()
      .eq('board_id', boardId);
    if (membersError && membersError.code !== '42P01') {
      // 42P01 = relation does not exist – indicates board_members migration not applied
      // eslint-disable-next-line no-console
      console.error('[BoardsController] Failed to delete board_members for board', {
        projectId,
        boardId,
        error: membersError,
      });
      throw new HttpException(
        membersError.message ||
          'Failed to delete board members. Run kloudboard-backend/supabase/migrations/create_board_members.sql in Supabase.',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    const { error } = await service
      .from('boards')
      .delete()
      .eq('id', boardId)
      .eq('project_id', projectId);
    if (error) {
      // eslint-disable-next-line no-console
      console.error('[BoardsController] Failed to delete board', {
        projectId,
        boardId,
        error,
      });
      throw new HttpException(error.message || 'Failed to delete board', HttpStatus.INTERNAL_SERVER_ERROR);
    }
    return { success: true };
  }

  @Get(':boardId/members')
  async getBoardMembers(
    @Param('projectId') projectId: string,
    @Param('boardId') boardId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.projectsService.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();

    const { data: board, error: boardError } = await service
      .from('boards')
      .select('id, project_id')
      .eq('id', boardId)
      .eq('project_id', projectId)
      .maybeSingle();
    if (boardError || !board) {
      throw new HttpException('Board not found', HttpStatus.NOT_FOUND);
    }

    const { data: members, error } = await service
      .from('board_members')
      .select('user_id')
      .eq('board_id', boardId);

    if (error) {
      const code = (error as any).code;
      const message = (error as any).message || '';
      if (code === '42P01' || /relation ["']?board_members["']? does not exist/i.test(message)) {
        throw new HttpException(
          'Board members feature requires database migration. Run kloudboard-backend/supabase/migrations/create_board_members.sql in Supabase SQL Editor.',
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      }
      throw new HttpException(error.message || 'Failed to fetch board members', HttpStatus.INTERNAL_SERVER_ERROR);
    }

    return { members: members || [] };
  }

  @Post(':boardId/members')
  async addBoardMember(
    @Param('projectId') projectId: string,
    @Param('boardId') boardId: string,
    @Request() req: any,
    @Body() body: { user_id?: string },
  ) {
    const accessToken = extractAccessToken(req);
    await this.projectsService.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();

    const { data: board, error: boardError } = await service
      .from('boards')
      .select('id, project_id')
      .eq('id', boardId)
      .eq('project_id', projectId)
      .maybeSingle();
    if (boardError || !board) {
      throw new HttpException('Board not found', HttpStatus.NOT_FOUND);
    }

    const userId = typeof body.user_id === 'string' ? body.user_id : '';
    if (!userId) {
      throw new HttpException('user_id is required', HttpStatus.BAD_REQUEST);
    }

    const { data: member, error: memberError } = await service
      .from('project_members')
      .select('id')
      .eq('project_id', projectId)
      .eq('user_id', userId)
      .maybeSingle();

    if (memberError) {
      throw new HttpException(memberError.message || 'Failed to validate project member', HttpStatus.INTERNAL_SERVER_ERROR);
    }

    if (!member) {
      throw new HttpException('User is not a member of this project', HttpStatus.BAD_REQUEST);
    }

    const { data: row, error } = await service
      .from('board_members')
      .insert({ board_id: boardId, user_id: userId })
      .select()
      .single();

    if (error) {
      const code = (error as any).code;
      const message = (error as any).message || '';
      if (code === '42P01' || /relation ["']?board_members["']? does not exist/i.test(message)) {
        throw new HttpException(
          'Board members feature requires database migration. Run kloudboard-backend/supabase/migrations/create_board_members.sql in Supabase SQL Editor.',
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      }
      if (code === '23505' || /unique constraint|duplicate key/i.test(message)) {
        throw new HttpException('User is already a member of this board.', HttpStatus.CONFLICT);
      }
      if (code === '23503' || /foreign key|violates foreign key/i.test(message)) {
        throw new HttpException('User or board not found. Ensure the user is a project member.', HttpStatus.BAD_REQUEST);
      }
      throw new HttpException(error.message || 'Failed to add board member', HttpStatus.INTERNAL_SERVER_ERROR);
    }

    return { member: row };
  }

  @Delete(':boardId/members/:userId')
  async removeBoardMember(
    @Param('projectId') projectId: string,
    @Param('boardId') boardId: string,
    @Param('userId') userId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.projectsService.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();

    const { data: board, error: boardError } = await service
      .from('boards')
      .select('id, project_id')
      .eq('id', boardId)
      .eq('project_id', projectId)
      .maybeSingle();
    if (boardError || !board) {
      throw new HttpException('Board not found', HttpStatus.NOT_FOUND);
    }

    const { error } = await service
      .from('board_members')
      .delete()
      .eq('board_id', boardId)
      .eq('user_id', userId);

    if (error) {
      const code = (error as any).code;
      const message = (error as any).message || '';
      if (code === '42P01' || /relation ["']?board_members["']? does not exist/i.test(message)) {
        throw new HttpException(
          'Board members feature requires database migration. Run kloudboard-backend/supabase/migrations/create_board_members.sql in Supabase SQL Editor.',
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      }
      throw new HttpException(error.message || 'Failed to remove board member', HttpStatus.INTERNAL_SERVER_ERROR);
    }

    return { success: true };
  }

  @Post(':boardId/duplicate')
  async duplicateBoard(
    @Param('projectId') projectId: string,
    @Param('boardId') boardId: string,
    @Request() req: any,
    @Body()
    body: {
      name?: string;
      include_columns?: boolean;
      include_cards?: boolean;
      include_labels?: boolean;
      include_checklists?: boolean;
      include_completed_cards?: boolean;
      include_members?: boolean;
    },
  ) {
    const accessToken = extractAccessToken(req);
    await this.projectsService.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();

    const { data: sourceBoard, error: boardError } = await service
      .from('boards')
      .select('*')
      .eq('id', boardId)
      .eq('project_id', projectId)
      .maybeSingle();

    if (boardError || !sourceBoard) {
      throw new HttpException('Board not found', HttpStatus.NOT_FOUND);
    }

    const { data: maxOrder } = await service
      .from('boards')
      .select('order_index')
      .eq('project_id', projectId)
      .order('order_index', { ascending: false })
      .limit(1)
      .maybeSingle();

    const order_index = (maxOrder?.order_index ?? -1) + 1;
    const name =
      (body.name ?? '').trim() ||
      (typeof sourceBoard.name === 'string' && sourceBoard.name.trim()
        ? `${sourceBoard.name.trim()} (Copy)`
        : 'New Board');

    const insertData: Record<string, unknown> = {
      project_id: projectId,
      name,
      order_index,
    };

    if (typeof sourceBoard.description === 'string' && sourceBoard.description.trim()) {
      insertData.description = sourceBoard.description.trim();
    }

    if (typeof sourceBoard.color === 'string' && sourceBoard.color.trim()) {
      insertData.color = sourceBoard.color.trim();
    }

    if (typeof sourceBoard.image_url === 'string' && sourceBoard.image_url.trim()) {
      insertData.image_url = sourceBoard.image_url.trim();
    }

    if (typeof sourceBoard.emoji === 'string' && sourceBoard.emoji.trim()) {
      insertData.emoji = sourceBoard.emoji.trim();
    }

    const { data: newBoard, error: insertError } = await service
      .from('boards')
      .insert(insertData)
      .select()
      .single();

    if (insertError) {
      throw new HttpException(insertError.message || 'Failed to duplicate board', HttpStatus.INTERNAL_SERVER_ERROR);
    }

    return { board: newBoard };
  }
}
