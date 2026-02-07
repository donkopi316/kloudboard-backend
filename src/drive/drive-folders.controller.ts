import {
  Controller,
  Get,
  Post,
  Delete,
  Param,
  Query,
  Body,
  UseGuards,
  Request,
  BadRequestException,
} from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { DriveService } from './drive.service';
import { extractAccessToken } from '../common/utils/request.util';

@Controller('api/projects/:projectId/drive/folders')
@UseGuards(SupabaseAuthGuard)
export class DriveFoldersController {
  constructor(private readonly driveService: DriveService) {}

  @Get()
  async getFolders(
    @Param('projectId') projectId: string,
    @Request() req: any,
  ) {
    if (!req.user?.userId) {
      return { folders: [] };
    }
    const accessToken = extractAccessToken(req);
    return this.driveService.getFolders(projectId, req.user.userId, accessToken);
  }

  @Get(':folderId/permissions')
  async getFolderPermissions(
    @Param('projectId') projectId: string,
    @Param('folderId') folderId: string,
    @Request() req: any,
  ) {
    if (!req.user?.userId) {
      return { permissions: [] };
    }
    const accessToken = extractAccessToken(req);
    return this.driveService.getFolderPermissions(
      projectId,
      folderId,
      req.user.userId,
      accessToken,
    );
  }

  @Post(':folderId/permissions')
  async addFolderPermission(
    @Param('projectId') projectId: string,
    @Param('folderId') folderId: string,
    @Request() req: any,
    @Body()
    body: {
      user_id?: string | null;
      permission_level: string;
      inherit_to_children?: boolean;
    },
  ) {
    if (!req.user?.userId) {
      return { error: 'Authentication required' };
    }
    const accessToken = extractAccessToken(req);
    return this.driveService.addOrUpdateFolderPermission(
      projectId,
      folderId,
      req.user.userId,
      body,
      accessToken,
    );
  }

  @Delete(':folderId/permissions')
  async removeFolderPermission(
    @Param('projectId') projectId: string,
    @Param('folderId') folderId: string,
    @Query('permissionId') permissionId: string,
    @Request() req: any,
  ) {
    if (!req.user?.userId) {
      throw new BadRequestException('Authentication required');
    }
    if (!permissionId) {
      throw new BadRequestException('permissionId is required');
    }
    const accessToken = extractAccessToken(req);
    return this.driveService.removeFolderPermission(
      projectId,
      folderId,
      permissionId,
      req.user.userId,
      accessToken,
    );
  }
}
