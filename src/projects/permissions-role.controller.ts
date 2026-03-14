import {
  Controller,
  Get,
  Put,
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
import { extractAccessToken } from '../common/utils/request.util';

@Controller('api/projects/:projectId/permissions/:role')
@UseGuards(SupabaseAuthGuard)
export class PermissionsRoleController {
  constructor(private readonly supabaseService: SupabaseService) {}

  @Get()
  async getRolePermissions(
    @Param('projectId') projectId: string,
    @Param('role') role: string,
    @Request() req: any,
  ) {
    const decodedRole = decodeURIComponent(role);
    const accessToken = extractAccessToken(req);
    const supabase = accessToken
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();
    const { data: project } = await supabase.from('projects').select('user_id').eq('id', projectId).single();
    if (!project) throw new HttpException('Project not found', HttpStatus.NOT_FOUND);
    const isOwner = project.user_id === req.user.userId;
    const { data: membership } = await supabase
      .from('project_members')
      .select('id')
      .eq('project_id', projectId)
      .eq('user_id', req.user.userId)
      .maybeSingle();
    if (!isOwner && !membership) throw new HttpException('Forbidden', HttpStatus.FORBIDDEN);
    const service = this.supabaseService.getServiceClient();
    const { data: perm, error } = await service
      .from('project_permissions')
      .select('*')
      .eq('project_id', projectId)
      .eq('role', decodedRole)
      .maybeSingle();
    if (error) throw new HttpException(error.message || 'Failed to fetch permissions', HttpStatus.INTERNAL_SERVER_ERROR);
    return { permissions: perm || {} };
  }

  @Put()
  @Patch()
  async updateRolePermissions(
    @Param('projectId') projectId: string,
    @Param('role') role: string,
    @Request() req: any,
    @Body() body: { permissions: Record<string, unknown> },
  ) {
    const decodedRole = decodeURIComponent(role);
    if (!body.permissions) throw new HttpException('Permissions are required', HttpStatus.BAD_REQUEST);
    if (decodedRole.toLowerCase() === 'owner') {
      throw new HttpException('Cannot modify Owner role permissions', HttpStatus.BAD_REQUEST);
    }
    const accessToken = extractAccessToken(req);
    const supabase = accessToken
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();
    const { data: project } = await supabase.from('projects').select('user_id').eq('id', projectId).single();
    if (!project) throw new HttpException('Project not found', HttpStatus.NOT_FOUND);
    if (project.user_id !== req.user.userId) {
      throw new HttpException('Only project owners can update permissions', HttpStatus.FORBIDDEN);
    }
    const service = this.supabaseService.getServiceClient();
    const { data: existingRole, error: roleError } = await service
      .from('project_permissions')
      .select('role_tier')
      .eq('project_id', projectId)
      .eq('role', decodedRole)
      .maybeSingle();
    if (roleError || !existingRole) throw new HttpException('Role not found', HttpStatus.NOT_FOUND);
    if (existingRole.role_tier === 'guest') {
      throw new HttpException('Guest role permissions are fixed and cannot be modified', HttpStatus.BAD_REQUEST);
    }
    const { data: updatedRole, error: updateError } = await service
      .from('project_permissions')
      .update(body.permissions)
      .eq('project_id', projectId)
      .eq('role', decodedRole)
      .select()
      .single();
    if (updateError) throw new HttpException(updateError.message || 'Failed to update permissions', HttpStatus.INTERNAL_SERVER_ERROR);
    return { permissions: updatedRole };
  }

  @Delete()
  async deleteRolePermissions(
    @Param('projectId') projectId: string,
    @Param('role') role: string,
    @Request() req: any,
  ) {
    const decodedRole = decodeURIComponent(role);

    if (decodedRole.toLowerCase() === 'owner') {
      throw new HttpException('Cannot delete Owner role', HttpStatus.BAD_REQUEST);
    }

    const accessToken = extractAccessToken(req);
    const supabase = accessToken
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    const { data: project } = await supabase
      .from('projects')
      .select('user_id')
      .eq('id', projectId)
      .single();

    if (!project) {
      throw new HttpException('Project not found', HttpStatus.NOT_FOUND);
    }

    if (project.user_id !== req.user.userId) {
      throw new HttpException('Only project owners can delete permission templates', HttpStatus.FORBIDDEN);
    }

    const service = this.supabaseService.getServiceClient();
    const { data: existingRole, error: roleError } = await service
      .from('project_permissions')
      .select('role_tier')
      .eq('project_id', projectId)
      .eq('role', decodedRole)
      .maybeSingle();

    if (roleError || !existingRole) {
      throw new HttpException('Role not found', HttpStatus.NOT_FOUND);
    }

    if (existingRole.role_tier === 'guest') {
      throw new HttpException('Guest role permissions are fixed and cannot be deleted', HttpStatus.BAD_REQUEST);
    }

    const { error: deleteError } = await service
      .from('project_permissions')
      .delete()
      .eq('project_id', projectId)
      .eq('role', decodedRole);

    if (deleteError) {
      throw new HttpException(deleteError.message || 'Failed to delete permission template', HttpStatus.INTERNAL_SERVER_ERROR);
    }

    return { success: true };
  }
}
