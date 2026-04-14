import {
  Injectable,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { FirstPromoterService } from './firstpromoter.service';

function generateSlug(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
  const suffix = Math.random().toString(36).slice(2, 8);
  return `${base}-${suffix}`;
}

@Injectable()
export class BoardTemplatesService {
  private readonly logger = new Logger(BoardTemplatesService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly firstPromoter: FirstPromoterService,
  ) {}

  async saveAsTemplate(params: {
    projectId: string;
    boardId: string;
    userId: string;
    name?: string;
    description?: string;
    visibility?: string;
    templateId?: string;
    includeCards?: boolean;
    includeLabels?: boolean;
  }) {
    const service = this.supabase.getServiceClient();

    const { data: board, error: boardError } = await service
      .from('boards')
      .select('*')
      .eq('id', params.boardId)
      .eq('project_id', params.projectId)
      .maybeSingle();

    this.logger.log(`Board lookup: boardId=${params.boardId}, projectId=${params.projectId}, found=${!!board}, error=${boardError?.message || 'none'}`);

    if (boardError || !board) {
      throw new HttpException('Board not found', HttpStatus.NOT_FOUND);
    }

    const templateName = params.name?.trim() || board.name;
    const templateDescription = params.description?.trim() || null;
    const templateVisibility = ['private', 'workspace', 'shared', 'marketplace'].includes(params.visibility || '')
      ? params.visibility!
      : 'shared';

    // Fetch columns (stages) for this board; fall back to legacy rows with null board_id
    let stages: any[] = [];
    {
      const { data: scoped } = await service
        .from('kanban_stages')
        .select('id, name, color, order_index')
        .eq('project_id', params.projectId)
        .eq('board_id', params.boardId)
        .order('order_index', { ascending: true });
      stages = scoped || [];
      if (stages.length === 0) {
        const { data: legacy } = await service
          .from('kanban_stages')
          .select('id, name, color, order_index')
          .eq('project_id', params.projectId)
          .is('board_id', null)
          .order('order_index', { ascending: true });
        stages = legacy || [];
      }
    }

    // Fetch labels if requested
    let labels: any[] = [];
    if (params.includeLabels !== false) {
      const { data: labelRows } = await service
        .from('project_labels')
        .select('id, name, color')
        .eq('project_id', params.projectId)
        .order('name');
      labels = labelRows || [];
    }

    // Fetch cards if requested — same board scope as stages; map video.status → stage_name for previews
    let cards: any[] = [];
    if (params.includeCards) {
      let videoRows: any[] = [];
      const { data: scopedVideos } = await service
        .from('videos')
        .select('id, title, description, status, order_index')
        .eq('project_id', params.projectId)
        .eq('board_id', params.boardId)
        .order('order_index', { ascending: true });
      videoRows = scopedVideos || [];
      if (videoRows.length === 0) {
        const { data: legacyVideos } = await service
          .from('videos')
          .select('id, title, description, status, order_index')
          .eq('project_id', params.projectId)
          .is('board_id', null)
          .order('order_index', { ascending: true });
        videoRows = legacyVideos || [];
      }
      cards = videoRows.map((v) => {
        const status =
          typeof v.status === 'string' && v.status.trim() !== ''
            ? v.status.trim()
            : '';
        return {
          title: v.title,
          description: v.description ?? undefined,
          order_index: typeof v.order_index === 'number' ? v.order_index : 0,
          stage_name: status,
        };
      });
    }

    const snapshot = {
      columns: stages || [],
      labels,
      cards,
    };

    // Check if template already exists — explicit template_id, by board_id, or by name+project
    let existing: { id: string; slug: string; affiliate_code: string | null } | null = null;

    if (params.templateId) {
      const { data: byId } = await service
        .from('board_templates')
        .select('id, slug, affiliate_code')
        .eq('id', params.templateId)
        .eq('created_by', params.userId)
        .maybeSingle();
      existing = byId;
    }

    if (!existing) {
      const { data: byBoardId } = await service
        .from('board_templates')
        .select('id, slug, affiliate_code')
        .eq('board_id', params.boardId)
        .eq('created_by', params.userId)
        .maybeSingle();

      if (byBoardId) {
        existing = byBoardId;
      } else {
        const { data: byName } = await service
          .from('board_templates')
          .select('id, slug, affiliate_code')
          .eq('project_id', params.projectId)
          .eq('name', templateName)
          .eq('created_by', params.userId)
          .maybeSingle();
        existing = byName;
      }
    }

    if (existing) {
      // Update existing template
      // Ensure affiliate code exists on update too
      let affiliateCode = existing.affiliate_code;
      if (!affiliateCode) {
        affiliateCode = await this.ensureAffiliateCode(params.userId);
      }

      const { data: updated, error: updateError } = await service
        .from('board_templates')
        .update({
          board_id: params.boardId,
          name: templateName,
          description: templateDescription,
          snapshot,
          include_cards: params.includeCards || false,
          include_labels: params.includeLabels !== false,
          visibility: templateVisibility,
          ...(affiliateCode && { affiliate_code: affiliateCode }),
          updated_at: new Date().toISOString(),
        })
        .eq('id', existing.id)
        .select()
        .single();

      if (updateError) {
        throw new HttpException(
          updateError.message || 'Failed to update template',
          HttpStatus.INTERNAL_SERVER_ERROR,
        );
      }

      return { template: updated };
    }

    // Create new template
    const slug = generateSlug(templateName);
    const affiliateCode = await this.ensureAffiliateCode(params.userId);

    const { data: template, error: insertError } = await service
      .from('board_templates')
      .insert({
        board_id: params.boardId,
        project_id: params.projectId,
        created_by: params.userId,
        name: templateName,
        description: templateDescription,
        slug,
        visibility: templateVisibility,
        include_cards: params.includeCards || false,
        include_labels: params.includeLabels !== false,
        affiliate_code: affiliateCode,
        snapshot,
      })
      .select()
      .single();

    if (insertError) {
      throw new HttpException(
        insertError.message || 'Failed to create template',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    return { template };
  }

  async getUserTemplates(userId: string, projectId?: string) {
    const service = this.supabase.getServiceClient();

    let query = service
      .from('board_templates')
      .select('*')
      .eq('created_by', userId)
      .order('created_at', { ascending: false });

    if (projectId) {
      query = query.eq('project_id', projectId);
    }

    const { data: templates, error } = await query;

    if (error) return { templates: [] };

    const enriched = (templates || []).map(t => {
      const snapshot = (t.snapshot || {}) as { columns?: any[]; cards?: any[]; labels?: any[] };
      return {
        ...t,
        stage_count: snapshot.columns?.length || 0,
        card_count: snapshot.cards?.length || 0,
        label_count: snapshot.labels?.length || 0,
      };
    });

    return { templates: enriched };
  }

  async getMarketplaceTemplates() {
    const service = this.supabase.getServiceClient();

    const { data: templates, error } = await service
      .from('board_templates')
      .select('id, name, description, slug, created_by, use_count, snapshot, created_at, updated_at')
      .eq('visibility', 'marketplace')
      .order('use_count', { ascending: false });

    if (error) return { templates: [] };

    // Enrich with creator info
    const userIds = [...new Set((templates || []).map(t => t.created_by))];
    let usersMap: Record<string, { full_name: string; avatar_url: string }> = {};
    if (userIds.length > 0) {
      const { data: users } = await service
        .from('users')
        .select('id, full_name, avatar_url')
        .in('id', userIds);
      if (users) {
        usersMap = Object.fromEntries(users.map(u => [u.id, u]));
      }
    }

    const enriched = (templates || []).map(t => {
      const snapshot = (t.snapshot || {}) as { columns?: any[]; cards?: any[] };
      const user = usersMap[t.created_by];
      return {
        id: t.id,
        name: t.name,
        description: t.description,
        use_count: t.use_count || 0,
        stage_count: snapshot.columns?.length || 0,
        card_count: snapshot.cards?.length || 0,
        creator_name: user?.full_name || null,
        creator_avatar_url: user?.avatar_url || null,
        created_at: t.created_at,
      };
    });

    return { templates: enriched };
  }

  async getTemplateBySlug(slug: string) {
    const service = this.supabase.getServiceClient();

    const { data: template, error } = await service
      .from('board_templates')
      .select('*')
      .eq('slug', slug)
      .eq('visibility', 'shared')
      .maybeSingle();

    if (error || !template) {
      throw new HttpException('Template not found', HttpStatus.NOT_FOUND);
    }

    return { template };
  }

  async useTemplate(slugOrId: string, params: {
    projectId: string;
    userId: string;
    boardName?: string;
  }) {
    const service = this.supabase.getServiceClient();

    // Try lookup by ID first (UUID format), then by slug
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(slugOrId);

    let template: any = null;
    if (isUuid) {
      const { data } = await service
        .from('board_templates')
        .select('*')
        .eq('id', slugOrId)
        .maybeSingle();
      template = data;
    }
    if (!template) {
      const { data } = await service
        .from('board_templates')
        .select('*')
        .eq('slug', slugOrId)
        .maybeSingle();
      template = data;
    }

    if (!template) {
      throw new HttpException('Template not found', HttpStatus.NOT_FOUND);
    }

    // Only the owner or shared/marketplace templates can be used
    if (template.created_by !== params.userId && template.visibility === 'private') {
      throw new HttpException('Template not found', HttpStatus.NOT_FOUND);
    }

    const snapshot = template.snapshot as {
      columns?: any[];
      labels?: any[];
      cards?: any[];
    };

    // Create a new board from the template
    const { data: maxOrder } = await service
      .from('boards')
      .select('order_index')
      .eq('project_id', params.projectId)
      .order('order_index', { ascending: false })
      .limit(1)
      .maybeSingle();

    const orderIndex = (maxOrder?.order_index ?? -1) + 1;

    const { data: board, error: boardError } = await service
      .from('boards')
      .insert({
        project_id: params.projectId,
        name: params.boardName?.trim() || template.name,
        order_index: orderIndex,
      })
      .select()
      .single();

    if (boardError) {
      throw new HttpException(
        boardError.message || 'Failed to create board',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    // Create columns — must set board_id so Kanban loads stages for this board
    if (snapshot.columns?.length) {
      const stageInserts = snapshot.columns.map((col: any, idx: number) => ({
        project_id: params.projectId,
        board_id: board.id,
        name: col.name,
        color: col.color || '#6366f1',
        order_index:
          typeof col.order_index === 'number' ? col.order_index : idx + 1,
      }));
      const { error: stagesError } = await service
        .from('kanban_stages')
        .insert(stageInserts);
      if (stagesError) {
        this.logger.error(
          `useTemplate: failed to insert stages — ${stagesError.message}`,
        );
        throw new HttpException(
          stagesError.message || 'Failed to create board columns',
          HttpStatus.INTERNAL_SERVER_ERROR,
        );
      }
    }

    // Create labels (project-level; ignore failures e.g. duplicate names)
    if (snapshot.labels?.length) {
      const labelInserts = snapshot.labels.map((label: any) => ({
        project_id: params.projectId,
        name: label.name,
        color: label.color || '#6b7280',
      }));
      const { error: labelsError } = await service
        .from('project_labels')
        .insert(labelInserts);
      if (labelsError) {
        this.logger.warn(
          `useTemplate: labels insert skipped — ${labelsError.message}`,
        );
      }
    }

    // Copy cards when the template was published with include_cards
    const includeCards = template.include_cards === true;
    if (
      includeCards &&
      Array.isArray(snapshot.cards) &&
      snapshot.cards.length > 0
    ) {
      const { data: newStages, error: stagesFetchError } = await service
        .from('kanban_stages')
        .select('id, name, order_index')
        .eq('project_id', params.projectId)
        .eq('board_id', board.id)
        .order('order_index', { ascending: true });

      if (stagesFetchError) {
        this.logger.warn(
          `useTemplate: could not load stages for cards — ${stagesFetchError.message}`,
        );
      } else {
        const stagesList = newStages || [];
        const resolveStageId = (stageName: string): string | null => {
          const t = (stageName || '').trim();
          if (!t) return stagesList[0]?.id ?? null;
          const m = stagesList.find((s) => (s.name || '').trim() === t);
          return m?.id ?? null;
        };

        const cardRows = snapshot.cards.map((card: any, idx: number) => {
          const stageName =
            typeof card.stage_name === 'string' && card.stage_name.trim() !== ''
              ? card.stage_name.trim()
              : typeof card.status === 'string'
                ? card.status.trim()
                : '';
          const status =
            stageName ||
            (stagesList[0]?.name && String(stagesList[0].name).trim()) ||
            'add';
          const kanban_stage_id =
            resolveStageId(stageName) ?? resolveStageId(status);

          return {
            project_id: params.projectId,
            board_id: board.id,
            title:
              typeof card.title === 'string' && card.title.trim() !== ''
                ? card.title.trim()
                : 'Untitled',
            description:
              typeof card.description === 'string' ? card.description : null,
            status,
            order_index:
              typeof card.order_index === 'number' ? card.order_index : idx,
            kanban_stage_id,
          };
        });

        const { error: videosError } = await service
          .from('videos')
          .insert(cardRows);
        if (videosError) {
          this.logger.error(
            `useTemplate: failed to insert cards — ${videosError.message}`,
          );
          throw new HttpException(
            videosError.message || 'Failed to copy template cards',
            HttpStatus.INTERNAL_SERVER_ERROR,
          );
        }
      }
    }

    // Increment use count
    await service
      .from('board_templates')
      .update({ use_count: (template.use_count || 0) + 1 })
      .eq('id', template.id);

    return { board };
  }

  async updateTemplateVisibility(
    templateId: string,
    userId: string,
    visibility: string,
  ) {
    const service = this.supabase.getServiceClient();

    if (!['private', 'workspace', 'shared', 'marketplace'].includes(visibility)) {
      throw new HttpException('Invalid visibility value', HttpStatus.BAD_REQUEST);
    }

    const { data: template } = await service
      .from('board_templates')
      .select('id, created_by')
      .eq('id', templateId)
      .maybeSingle();

    if (!template) {
      throw new HttpException('Template not found', HttpStatus.NOT_FOUND);
    }

    if (template.created_by !== userId) {
      throw new HttpException('You do not have permission to modify this template', HttpStatus.FORBIDDEN);
    }

    const { data: updated, error } = await service
      .from('board_templates')
      .update({ visibility, updated_at: new Date().toISOString() })
      .eq('id', templateId)
      .select('id, visibility')
      .single();

    if (error) {
      throw new HttpException(error.message || 'Failed to update template', HttpStatus.INTERNAL_SERVER_ERROR);
    }

    return { template: updated };
  }

  async deleteTemplate(templateId: string, userId: string) {
    const service = this.supabase.getServiceClient();

    const { data: template } = await service
      .from('board_templates')
      .select('id, created_by')
      .eq('id', templateId)
      .maybeSingle();

    if (!template) {
      throw new HttpException('Template not found', HttpStatus.NOT_FOUND);
    }

    if (template.created_by !== userId) {
      throw new HttpException('You do not have permission to delete this template', HttpStatus.FORBIDDEN);
    }

    const { error } = await service
      .from('board_templates')
      .delete()
      .eq('id', templateId);

    if (error) {
      throw new HttpException(error.message || 'Failed to delete template', HttpStatus.INTERNAL_SERVER_ERROR);
    }

    return { success: true };
  }

  async trackReferral(params: { newUserEmail: string; newUserId: string; refCode: string }) {
    const result = await this.firstPromoter.createLead({
      email: params.newUserEmail,
      refId: params.refCode,
      uid: params.newUserId,
    });

    if (!result) {
      this.logger.warn(`Failed to track referral for ${params.newUserEmail} with ref ${params.refCode}`);
    }

    return { tracked: !!result };
  }

  private async ensureAffiliateCode(userId: string): Promise<string | null> {
    const service = this.supabase.getServiceClient();

    // Check if user already has a FirstPromoter account
    const { data: user } = await service
      .from('users')
      .select('email, full_name, firstpromoter_id')
      .eq('id', userId)
      .maybeSingle();

    if (!user) return null;

    if (user.firstpromoter_id) {
      // Already has promoter account — get their ref code
      const promoter = await this.firstPromoter.getPromoter(user.email);
      return promoter?.default_ref_id || null;
    }

    // Create new promoter
    const nameParts = (user.full_name || '').split(' ');
    const promoter = await this.firstPromoter.createPromoter({
      email: user.email,
      firstName: nameParts[0] || '',
      lastName: nameParts.slice(1).join(' ') || '',
      custId: userId,
    });

    if (!promoter) return null;

    // Store promoter ID
    await service
      .from('users')
      .update({ firstpromoter_id: String(promoter.id) })
      .eq('id', userId);

    return promoter.default_ref_id;
  }
}
