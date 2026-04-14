import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  Request,
  ForbiddenException,
} from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { BoardTemplatesService } from './board-templates.service';
import { extractAccessToken } from '../common/utils/request.util';
import { ProjectsService } from '../projects/projects.service';
import { SupabaseService } from '../supabase/supabase.service';

@Controller('api')
export class BoardTemplatesController {
  private static readonly TEMPLATES_APPLY_TIER_DEFAULTS: Record<string, boolean> = {
    owner: true,
    freelancer: true,
    member: false,
    guest: false,
  };

  constructor(
    private readonly boardTemplatesService: BoardTemplatesService,
    private readonly projectsService: ProjectsService,
    private readonly supabaseService: SupabaseService,
  ) {}

  @Post('projects/:projectId/boards/:boardId/save-as-template')
  @UseGuards(SupabaseAuthGuard)
  async saveAsTemplate(
    @Param('projectId') projectId: string,
    @Param('boardId') boardId: string,
    @Request() req: any,
    @Body() body: {
      name?: string;
      description?: string;
      visibility?: string;
      template_id?: string;
      include_cards?: boolean;
      include_labels?: boolean;
    },
  ) {
    const accessToken = extractAccessToken(req);
    await this.projectsService.ensureProjectAccess(projectId, req.user.userId, accessToken);

    return this.boardTemplatesService.saveAsTemplate({
      projectId,
      boardId,
      userId: req.user.userId,
      name: body.name,
      description: body.description,
      visibility: body.visibility,
      templateId: body.template_id,
      includeCards: body.include_cards ?? true,
      includeLabels: body.include_labels ?? true,
    });
  }

  @Get('board-templates')
  @UseGuards(SupabaseAuthGuard)
  async getUserTemplates(
    @Request() req: any,
    @Query('project_id') projectId?: string,
  ) {
    return this.boardTemplatesService.getUserTemplates(req.user.userId, projectId);
  }

  @Get('board-templates/marketplace')
  async getMarketplaceTemplates() {
    return this.boardTemplatesService.getMarketplaceTemplates();
  }

  @Get('board-templates/:slug')
  async getTemplateBySlug(@Param('slug') slug: string) {
    return this.boardTemplatesService.getTemplateBySlug(slug);
  }

  @Post('board-templates/:slug/use')
  @UseGuards(SupabaseAuthGuard)
  async useTemplate(
    @Param('slug') slug: string,
    @Request() req: any,
    @Body() body: { project_id: string; board_name?: string },
  ) {
    const accessToken = extractAccessToken(req);
    await this.projectsService.ensureProjectAccess(body.project_id, req.user.userId, accessToken);
    await this.ensureTemplatesApplyPermission(body.project_id, req.user.userId);

    return this.boardTemplatesService.useTemplate(slug, {
      projectId: body.project_id,
      userId: req.user.userId,
      boardName: body.board_name,
    });
  }

  private async ensureTemplatesApplyPermission(projectId: string, userId: string) {
    const service = this.supabaseService.getServiceClient();

    const { data: project } = await service
      .from('projects')
      .select('user_id')
      .eq('id', projectId)
      .single();

    if (!project) return;

    // Owner always allowed
    if (project.user_id === userId) return;

    const { data: member } = await service
      .from('project_members')
      .select('role_tier, permissions')
      .eq('project_id', projectId)
      .eq('user_id', userId)
      .maybeSingle();

    if (!member) {
      throw new ForbiddenException("You don't have permission to apply templates in this project");
    }

    const permissions = (member.permissions || {}) as Record<string, unknown>;
    const tier = (member.role_tier || 'member').toString().toLowerCase();

    // Check explicit permission first, fall back to tier default
    if (permissions.templates_apply !== undefined) {
      if (!permissions.templates_apply) {
        throw new ForbiddenException("You don't have permission to apply templates in this project");
      }
      return;
    }

    const tierDefault = BoardTemplatesController.TEMPLATES_APPLY_TIER_DEFAULTS[tier] ?? false;
    if (!tierDefault) {
      throw new ForbiddenException("You don't have permission to apply templates in this project");
    }
  }

  @Patch('board-templates/:templateId')
  @UseGuards(SupabaseAuthGuard)
  async updateTemplateVisibility(
    @Param('templateId') templateId: string,
    @Request() req: any,
    @Body() body: { visibility: string },
  ) {
    return this.boardTemplatesService.updateTemplateVisibility(
      templateId,
      req.user.userId,
      body.visibility,
    );
  }

  @Delete('board-templates/:templateId')
  @UseGuards(SupabaseAuthGuard)
  async deleteTemplate(
    @Param('templateId') templateId: string,
    @Request() req: any,
  ) {
    return this.boardTemplatesService.deleteTemplate(templateId, req.user.userId);
  }

  @Post('auth/track-referral')
  @UseGuards(SupabaseAuthGuard)
  async trackReferral(
    @Request() req: any,
    @Body() body: { ref_code: string },
  ) {
    return this.boardTemplatesService.trackReferral({
      newUserEmail: req.user.email,
      newUserId: req.user.userId,
      refCode: body.ref_code,
    });
  }
}
