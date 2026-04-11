import {
  Controller,
  Get,
  Param,
  Req,
  Header,
  Logger,
} from '@nestjs/common';
import { Request } from 'express';
import { SupabaseService } from '../supabase/supabase.service';

type MemberPermissionsResponse = {
  isOwner: boolean;
  permissions: Record<string, unknown> | null;
  role_tier: string | null;
  role: string | null;
};

const EMPTY: MemberPermissionsResponse = {
  isOwner: false,
  permissions: null,
  role_tier: null,
  role: null,
};

/**
 * Member-permissions endpoint is intentionally NOT behind SupabaseAuthGuard.
 * The frontend hook (`useProjectPermissions`) is called on every page mount,
 * including early-render, invite redirects, and logout transitions where the
 * session may not be ready. Returning 401/404 in those cases blocks the UI.
 * This endpoint always returns 200 with a soft fallback payload instead.
 */
@Controller('api/projects/:projectId/member-permissions')
export class MemberPermissionsController {
  private readonly logger = new Logger(MemberPermissionsController.name);

  constructor(private readonly supabaseService: SupabaseService) {}

  @Get()
  @Header('Cache-Control', 'no-store, no-cache, must-revalidate')
  async getMemberPermissions(
    @Param('projectId') projectId: string,
    @Req() req: Request,
  ): Promise<MemberPermissionsResponse> {
    try {
      const authHeader = req.headers?.authorization;
      const token =
        typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
          ? authHeader.replace('Bearer ', '').trim()
          : null;

      if (!token) return EMPTY;

      const anon = this.supabaseService.getClient();
      const { data: userData, error: userError } =
        await anon.auth.getUser(token);
      const user = userData?.user;
      if (userError || !user) return EMPTY;

      // Per-user auth-scoped client — reads flow through RLS for the
      // authenticated user. No service role anywhere.
      const supabase =
        await this.supabaseService.getAuthenticatedClient(token);

      const { data: project } = await supabase
        .from('projects')
        .select('user_id')
        .eq('id', projectId)
        .maybeSingle();

      if (!project) return EMPTY;

      if (project.user_id === user.id) {
        return {
          isOwner: true,
          permissions: null,
          role_tier: 'owner',
          role: 'owner',
        };
      }

      const { data: member } = await supabase
        .from('project_members')
        .select('permissions, role_tier, role')
        .eq('project_id', projectId)
        .eq('user_id', user.id)
        .maybeSingle();

      if (!member) return EMPTY;

      const permissions =
        member.permissions && typeof member.permissions === 'object'
          ? (member.permissions as Record<string, unknown>)
          : null;

      return {
        isOwner: false,
        permissions,
        role_tier: (member.role_tier as string | null) ?? null,
        role: (member.role as string | null) ?? null,
      };
    } catch (err) {
      this.logger.warn(
        `[getMemberPermissions] soft-failing: ${err instanceof Error ? err.message : String(err)}`,
      );
      return EMPTY;
    }
  }
}
