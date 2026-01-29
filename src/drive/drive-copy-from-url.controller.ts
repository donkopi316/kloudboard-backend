import {
  Body,
  Controller,
  HttpException,
  HttpStatus,
  Param,
  Post,
  UseGuards,
  Request,
} from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { DriveService } from './drive.service';
import { extractAccessToken } from '../common/utils/request.util';

@Controller('api/projects/:projectId/drive/copy-from-url')
@UseGuards(SupabaseAuthGuard)
export class DriveCopyFromUrlController {
  constructor(private readonly driveService: DriveService) {}

  @Post()
  async copyFromUrl(
    @Param('projectId') projectId: string,
    @Request() req: any,
    @Body()
    body: {
      sourceUrl: string;
      fileName: string;
      parentId?: string | null;
      mimeType?: string | null;
      prefix?: string | null;
    },
  ) {
    if (!req.user?.userId) {
      throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    }
    const accessToken = extractAccessToken(req);
    return this.driveService.copyFromUrl(
      projectId,
      req.user.userId,
      accessToken || undefined,
      body,
    );
  }
}
