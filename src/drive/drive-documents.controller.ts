import {
  Body,
  Controller,
  Param,
  Post,
  UseGuards,
  Request,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { DriveService } from './drive.service';

interface CreateDocumentDto {
  name: string;
  parentId?: string | null;
}

@Controller('api/projects/:projectId/drive/documents')
@UseGuards(SupabaseAuthGuard)
export class DriveDocumentsController {
  constructor(private readonly driveService: DriveService) {}

  @Post()
  async createDocument(
    @Param('projectId') projectId: string,
    @Body() body: CreateDocumentDto,
    @Request() req: any,
  ) {
    if (!req.user?.userId) {
      throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    }

    const authHeader = req.headers.authorization;
    const accessToken =
      authHeader && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7)
        : null;

    return this.driveService.createDocument(
      projectId,
      body,
      req.user.userId,
      accessToken,
    );
  }
}
