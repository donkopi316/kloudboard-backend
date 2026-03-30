import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { ChatAccessService } from './chat-access.service';
import { CreateChannelCategoryDto } from './dto/create-channel-category.dto';
import { UpdateChannelCategoryDto } from './dto/update-channel-category.dto';
import { ReorderChannelCategoriesDto } from './dto/reorder-channel-categories.dto';
import { ReorderChannelsSidebarDto } from './dto/reorder-channels-sidebar.dto';

@Injectable()
export class ChatCategoriesService {
  constructor(
    private readonly supabaseService: SupabaseService,
    private readonly chatAccessService: ChatAccessService,
  ) {}

  private async requireOwner(projectId: string, userId: string) {
    const { isOwner } =
      await this.chatAccessService.verifyProjectAccess(projectId, userId);
    if (!isOwner) {
      throw new ForbiddenException(
        'Only project owners can manage channel categories',
      );
    }
  }

  async listCategories(projectId: string, userId: string) {
    await this.chatAccessService.verifyProjectAccess(projectId, userId);
    const supabase = this.supabaseService.getServiceClient();
    const { data, error } = await supabase
      .from('channel_categories')
      .select('*')
      .eq('project_id', projectId)
      .order('position', { ascending: true });

    if (error) {
      throw new Error(`Failed to list categories: ${error.message}`);
    }
    return { categories: data || [] };
  }

  async createCategory(
    projectId: string,
    userId: string,
    dto: CreateChannelCategoryDto,
  ) {
    await this.requireOwner(projectId, userId);
    const supabase = this.supabaseService.getServiceClient();

    const { data: existing } = await supabase
      .from('channel_categories')
      .select('position')
      .eq('project_id', projectId)
      .order('position', { ascending: false })
      .limit(1);

    const nextPosition =
      existing && existing.length > 0
        ? (existing[0].position as number) + 1
        : 0;

    const now = new Date().toISOString();
    const { data: row, error } = await supabase
      .from('channel_categories')
      .insert({
        project_id: projectId,
        name: dto.name.trim(),
        position: nextPosition,
        created_at: now,
        updated_at: now,
      })
      .select()
      .single();

    if (error || !row) {
      throw new Error(
        `Failed to create category: ${error?.message || 'Unknown error'}`,
      );
    }
    return { category: row };
  }

  async updateCategory(
    projectId: string,
    categoryId: string,
    userId: string,
    dto: UpdateChannelCategoryDto,
  ) {
    await this.requireOwner(projectId, userId);
    const supabase = this.supabaseService.getServiceClient();

    const { data: current, error: fetchErr } = await supabase
      .from('channel_categories')
      .select('id')
      .eq('id', categoryId)
      .eq('project_id', projectId)
      .maybeSingle();

    if (fetchErr || !current) {
      throw new NotFoundException('Category not found');
    }

    const payload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (dto.name !== undefined) {
      payload.name = dto.name.trim();
    }
    if (dto.position !== undefined) {
      payload.position = dto.position;
    }

    const { data: updated, error } = await supabase
      .from('channel_categories')
      .update(payload)
      .eq('id', categoryId)
      .eq('project_id', projectId)
      .select()
      .single();

    if (error || !updated) {
      throw new Error(
        `Failed to update category: ${error?.message || 'Unknown error'}`,
      );
    }
    return { category: updated };
  }

  async deleteCategory(projectId: string, categoryId: string, userId: string) {
    await this.requireOwner(projectId, userId);
    const supabase = this.supabaseService.getServiceClient();

    const { error } = await supabase
      .from('channel_categories')
      .delete()
      .eq('id', categoryId)
      .eq('project_id', projectId);

    if (error) {
      throw new Error(`Failed to delete category: ${error.message}`);
    }
    return { ok: true };
  }

  async reorderCategories(
    projectId: string,
    userId: string,
    dto: ReorderChannelCategoriesDto,
  ) {
    await this.requireOwner(projectId, userId);
    const supabase = this.supabaseService.getServiceClient();
    const now = new Date().toISOString();

    for (const item of dto.items) {
      const { error } = await supabase
        .from('channel_categories')
        .update({ position: item.position, updated_at: now })
        .eq('id', item.id)
        .eq('project_id', projectId);

      if (error) {
        throw new Error(`Failed to reorder categories: ${error.message}`);
      }
    }
    return { ok: true };
  }

  async reorderChannelsSidebar(
    projectId: string,
    userId: string,
    dto: ReorderChannelsSidebarDto,
  ) {
    await this.requireOwner(projectId, userId);
    const supabase = this.supabaseService.getServiceClient();
    const now = new Date().toISOString();

    for (const item of dto.items) {
      const { data: channel, error: chErr } = await supabase
        .from('chat_channels')
        .select('id, project_id, type')
        .eq('id', item.channel_id)
        .eq('project_id', projectId)
        .maybeSingle();

      if (chErr || !channel) {
        throw new NotFoundException(`Channel not found: ${item.channel_id}`);
      }
      if (channel.type === 'dm') {
        throw new ForbiddenException('DM channels cannot be categorized');
      }

      if (item.category_id != null) {
        const { data: cat, error: catErr } = await supabase
          .from('channel_categories')
          .select('id')
          .eq('id', item.category_id)
          .eq('project_id', projectId)
          .maybeSingle();

        if (catErr || !cat) {
          throw new NotFoundException(
            `Category not found in project: ${item.category_id}`,
          );
        }
      }

      const { error: upErr } = await supabase
        .from('chat_channels')
        .update({
          category_id: item.category_id ?? null,
          sidebar_position: item.sidebar_position,
          updated_at: now,
        })
        .eq('id', item.channel_id)
        .eq('project_id', projectId);

      if (upErr) {
        throw new Error(`Failed to update channel order: ${upErr.message}`);
      }
    }
    return { ok: true };
  }

  /** Validates category belongs to project; returns null if dto omitted */
  async assertCategoryInProject(
    projectId: string,
    categoryId: string | null | undefined,
  ): Promise<string | null> {
    if (categoryId == null || categoryId === undefined) {
      return null;
    }
    const supabase = this.supabaseService.getServiceClient();
    const { data, error } = await supabase
      .from('channel_categories')
      .select('id')
      .eq('id', categoryId)
      .eq('project_id', projectId)
      .maybeSingle();

    if (error || !data) {
      throw new NotFoundException('Category not found in this project');
    }
    return categoryId;
  }

  async nextSidebarPosition(
    projectId: string,
    categoryId: string | null,
  ): Promise<number> {
    const supabase = this.supabaseService.getServiceClient();
    let q = supabase
      .from('chat_channels')
      .select('sidebar_position')
      .eq('project_id', projectId);

    if (categoryId == null) {
      q = q.is('category_id', null);
    } else {
      q = q.eq('category_id', categoryId);
    }

    const { data: rows, error } = await q
      .order('sidebar_position', { ascending: false })
      .limit(1);

    if (error) {
      return 0;
    }
    if (!rows?.length) {
      return 0;
    }
    return (rows[0].sidebar_position as number) + 1;
  }
}
