import {
  Body,
  Controller,
  Param,
  Post,
  Get,
  Delete,
  Patch,
  Query,
  UseGuards,
  Request,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { DriveService } from './drive.service';
const multer = require('multer');

interface CreateFolderDto {
  name: string;
  parentId?: string | null;
}

@Controller('api/projects/:projectId/drive/files')
@UseGuards(SupabaseAuthGuard)
export class DriveController {
  constructor(private readonly driveService: DriveService) { }

  @Get()
  async getFiles(
    @Param('projectId') projectId: string,
    @Query('parent_id') parentId: string | undefined,
    @Query('q') searchQuery: string | undefined,
    @Query('limit') limitParam: string | undefined,
    @Query('starred') starredParam: string | undefined,
    @Query('shared') sharedParam: string | undefined,
    @Query('trashed') trashedParam: string | undefined,
    @Query('all_files') allFilesParam: string | undefined,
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

      const starredOnly = starredParam === 'true';
      const sharedOnly = sharedParam === 'true';
      const trashedOnly = trashedParam === 'true';
      const allFilesOnly = allFilesParam === 'true';
      const parsedLimit = Number.parseInt(limitParam ?? '', 10);
      const limit =
        Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : undefined;
      return await this.driveService.getFiles(
        projectId,
        req.user.userId,
        accessToken,
        parentId,
        searchQuery,
        starredOnly,
        sharedOnly,
        trashedOnly,
        allFilesOnly,
        limit,
        req.user.email ?? null,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      const status = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message || 'Failed to fetch files', status);
    }
  }

  @Get(':fileId')
  async getFile(
    @Param('projectId') projectId: string,
    @Param('fileId') fileId: string,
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

      return await this.driveService.getFile(projectId, fileId, req.user.userId, accessToken);
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      const status = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message || 'Failed to fetch file', status);
    }
  }

  @Post()
  async createFolderOrUpload(
    @Param('projectId') projectId: string,
    @Body() body: CreateFolderDto,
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

    const contentType: string = (req.headers?.['content-type'] ||
      req.headers?.['Content-Type'] ||
      '') as string;

    /**
     * If the request is clearly NOT multipart (e.g. standard JSON body used for
     * creating folders) skip Multer entirely and go straight to the folder
     * creation path. This avoids Multer throwing "Content-Type was not one of
     * \"multipart/form-data\" or \"application/x-www-form-urlencoded\"" for
     * JSON requests.
     */
    const isMultipart =
      typeof contentType === 'string' &&
      contentType.toLowerCase().includes('multipart/form-data');

    if (isMultipart) {
      try {
        const upload = multer({ storage: multer.memoryStorage() }).single('file');

        const { file, fields } = await new Promise<{
          file: any;
          fields: Record<string, any>;
        }>((resolve, reject) => {
          upload(req, {} as any, (err: any) => {
            if (err) return reject(err);
            resolve({ file: (req as any).file, fields: (req as any).body || {} });
          });
        });

        if (!file) {
          throw new HttpException('No file provided', HttpStatus.BAD_REQUEST);
        }

        const parentId =
          typeof fields?.parent_id === 'string' ? fields.parent_id : null;

        const result = await this.driveService.uploadFile({
          projectId,
          userId: req.user.userId,
          accessToken,
          file,
          parentId,
        });

        if ((result as any)?.code === 'STORAGE_LIMIT_EXCEEDED') {
          throw new HttpException(result, HttpStatus.PAYLOAD_TOO_LARGE);
        }

        return result;
      } catch (error: any) {
        // If Multer rejects because the Content-Type is not actually multipart,
        // fall through and treat this as a standard folder-creation request.
        if (
          error instanceof TypeError &&
          typeof error.message === 'string' &&
          error.message.includes(
            'Content-Type was not one of "multipart/form-data" or "application/x-www-form-urlencoded"',
          )
        ) {
          // no-op: we'll handle below as JSON folder creation
        } else if (error instanceof HttpException) {
          // Re-throw rich HTTP exceptions (e.g. storage limit exceeded, bad file)
          throw error;
        } else {
          const message =
            error instanceof Error ? error.message : 'File upload failed';
          throw new HttpException(message, HttpStatus.BAD_REQUEST);
        }
      }
    }

    // Default: treat as "create folder" JSON request.
    return this.driveService.createFolder(
      projectId,
      body,
      req.user.userId,
      accessToken,
    );
  }

  @Patch(':fileId')
  async updateFile(
    @Param('projectId') projectId: string,
    @Param('fileId') fileId: string,
    @Body() body: { name?: string; starred?: boolean; document_content?: any; parent_id?: string | null },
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

      return await this.driveService.updateFile(projectId, fileId, body, req.user.userId, accessToken);
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      const status = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message || 'Failed to update file', status);
    }
  }

  @Delete('trash')
  async emptyTrash(
    @Param('projectId') projectId: string,
    @Request() req: any,
  ) {
    try {
      if (!req.user || !req.user.userId) {
        throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
      }

      return await this.driveService.emptyTrash(projectId, req.user.userId);
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      const status = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message || 'Failed to empty trash', status);
    }
  }

  @Delete(':fileId')
  async deleteFile(
    @Param('projectId') projectId: string,
    @Param('fileId') fileId: string,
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

      return await this.driveService.deleteFile(projectId, fileId, req.user.userId, accessToken);
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      const status = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message || 'Failed to delete file', status);
    }
  }
}
