import {
  Controller,
  Get,
  Param,
  UseGuards,
  Request,
  HttpException,
  HttpStatus,
  Header,
} from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { StorageService, StorageQuota, TeamCounts } from './storage.service';

@Controller('api/projects/:projectId/storage')
@UseGuards(SupabaseAuthGuard)
export class StorageController {
  constructor(private readonly storageService: StorageService) {}

  @Get()
  @Header('Cache-Control', 'private, max-age=60, stale-while-revalidate=120')
  async getStorageQuota(
    @Param('projectId') projectId: string,
    @Request() req: any,
  ) {
    try {
      if (!req.user || !req.user.userId) {
        throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
      }

      const authHeader = req.headers.authorization;
      const accessToken = authHeader && authHeader.startsWith('Bearer ') 
        ? authHeader.slice(7) 
        : null;

      return await this.storageService.getStorageQuota(projectId, req.user.userId, accessToken);
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      const status = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(
        message || 'Failed to fetch storage quota',
        status,
      );
    }
  }
}
