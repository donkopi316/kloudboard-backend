import { Controller, Get, Param, UseGuards, Request } from '@nestjs/common';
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
}
