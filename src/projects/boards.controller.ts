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
  ) {}

  private async ensureProjectAccess(projectId: string, userId: string, accessToken?: string) {
    const supabase = accessToken
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();
    const { data: project } = await supabase.from('projects').select('user_id').eq('id', projectId).single();
    if (!project) throw new HttpException('Project not found', HttpStatus.NOT_FOUND);
    const isOwner = project.user_id === userId;
    const { data: membership } = await supabase
      .from('project_members')
      .select('id')
      .eq('project_id', projectId)
      .eq('user_id', userId)
      .maybeSingle();
    if (!isOwner && !membership) throw new HttpException('Not a project member', HttpStatus.FORBIDDEN);
    return supabase;
  }

  @Get()
  async getBoards(
    @Param('projectId') projectId: string,
    @Request() req: any,
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { data: boards, error } = await service
      .from('boards')
      .select('*')
      .eq('project_id', projectId)
      .order('order_index', { ascending: true });
    if (error) return { boards: [] };
    return { boards: boards || [] };
  }

  @Post()
  async createBoard(
    @Param('projectId') projectId: string,
    @Request() req: any,
    @Body() body: { name?: string; description?: string },
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureProjectAccess(projectId, req.user.userId, accessToken);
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
    await this.ensureProjectAccess(projectId, req.user.userId, accessToken);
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
    await this.ensureProjectAccess(projectId, req.user.userId, accessToken);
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
    await this.ensureProjectAccess(projectId, req.user.userId, accessToken);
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
    await this.ensureProjectAccess(projectId, req.user.userId, accessToken);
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
    await this.ensureProjectAccess(projectId, req.user.userId, accessToken);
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
    @Body() body: { name?: string; order_index?: number },
  ) {
    const accessToken = extractAccessToken(req);
    await this.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const updates: Record<string, unknown> = {};
    if (typeof body.name === 'string') updates.name = body.name.trim();
    if (typeof body.order_index === 'number') updates.order_index = body.order_index;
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
    await this.ensureProjectAccess(projectId, req.user.userId, accessToken);
    const service = this.supabaseService.getServiceClient();
    const { error } = await service.from('boards').delete().eq('id', boardId).eq('project_id', projectId);
    if (error) throw new HttpException(error.message || 'Failed to delete board', HttpStatus.INTERNAL_SERVER_ERROR);
    return { success: true };
  }
}
