import {
  Controller,
  Get,
  Post,
  Param,
  Request,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  HttpException,
  HttpStatus,
  StreamableFile,
  Header,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import * as multer from 'multer';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { SupabaseService } from '../supabase/supabase.service';
import { B2Service, B2_BUCKETS } from '../storage/b2.service';
import {
  statDriveFile,
  readDriveFile,
  writeDriveFile,
} from './drive-local-storage';

const MAX_THUMB_SIZE = 512 * 1024; // 512 KB

function thumbnailObjectKey(storagePath: string): string {
  const base = String(storagePath).replace(/^\/+/, '').trim();
  if (!base || base.includes('..')) {
    throw new HttpException('Invalid storage path', HttpStatus.BAD_REQUEST);
  }
  return `${base}.thumb.jpg`;
}

@Controller('api/projects/:projectId/drive/files/:fileId/thumbnail')
@UseGuards(SupabaseAuthGuard)
export class DriveFileThumbnailController {
  constructor(
    private readonly supabaseService: SupabaseService,
    private readonly b2: B2Service,
  ) {}

  @Post()
  @UseInterceptors(
    FileInterceptor('thumbnail', {
      storage: multer.memoryStorage(),
      limits: { fileSize: MAX_THUMB_SIZE },
    }),
  )
  async uploadThumbnail(
    @Param('projectId') projectId: string,
    @Param('fileId') fileId: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Request() req: any,
  ) {
    if (!req.user?.userId) {
      throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    }

    const serviceClient = this.supabaseService.getServiceClient();
    const { data: driveFile, error } = await serviceClient
      .from('drive_files')
      .select('storage_path, mime_type, uploaded_by, project_id, metadata')
      .eq('id', fileId)
      .eq('project_id', projectId)
      .maybeSingle();

    if (error || !driveFile || !driveFile.storage_path) {
      throw new HttpException('File not found', HttpStatus.NOT_FOUND);
    }

    if (!driveFile.mime_type?.startsWith('video/')) {
      throw new HttpException(
        'Thumbnails only for video files',
        HttpStatus.BAD_REQUEST,
      );
    }

    const thumbKey = thumbnailObjectKey(driveFile.storage_path);

    const existsInB2 = await this.b2.fileExists(
      B2_BUCKETS.DRIVE_FILES,
      thumbKey,
    );
    const existingLocal = await statDriveFile(thumbKey);
    if (existsInB2 || existingLocal) {
      const currentMeta =
        (driveFile as any).metadata &&
        typeof (driveFile as any).metadata === 'object'
          ? (driveFile as any).metadata
          : {};
      if (!(currentMeta as any).has_thumbnail) {
        await serviceClient
          .from('drive_files')
          .update({
            metadata: { ...currentMeta, has_thumbnail: true },
          })
          .eq('id', fileId)
          .eq('project_id', projectId);
      }
      return { ok: true, cached: true };
    }

    let thumbBuffer: Buffer;

    if (file) {
      thumbBuffer = file.buffer;
    } else {
      const raw = (req as any).body;
      if (Buffer.isBuffer(raw) && raw.length > 0) {
        thumbBuffer = raw;
      } else if (raw instanceof Uint8Array && raw.length > 0) {
        thumbBuffer = Buffer.from(raw);
      } else {
        throw new HttpException(
          'No thumbnail provided',
          HttpStatus.BAD_REQUEST,
        );
      }
    }

    if (thumbBuffer.length > MAX_THUMB_SIZE) {
      throw new HttpException('Thumbnail too large', HttpStatus.BAD_REQUEST);
    }

    await this.b2.uploadFile(
      B2_BUCKETS.DRIVE_FILES,
      thumbKey,
      thumbBuffer,
      'image/jpeg',
      { cacheControl: 'public, max-age=31536000, immutable' },
    );

    try {
      await writeDriveFile(thumbKey, thumbBuffer);
    } catch {
      /* optional local cache for dev — ignore */
    }

    const currentMeta =
      (driveFile as any).metadata &&
      typeof (driveFile as any).metadata === 'object'
        ? (driveFile as any).metadata
        : {};
    await serviceClient
      .from('drive_files')
      .update({ metadata: { ...currentMeta, has_thumbnail: true } })
      .eq('id', fileId)
      .eq('project_id', projectId);

    return { ok: true };
  }

  @Get()
  @Header('Cache-Control', 'public, max-age=31536000, immutable')
  async getThumbnail(
    @Param('projectId') projectId: string,
    @Param('fileId') fileId: string,
    @Request() req: any,
  ) {
    if (!req.user?.userId) {
      throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    }

    const serviceClient = this.supabaseService.getServiceClient();
    const { data: driveFile, error } = await serviceClient
      .from('drive_files')
      .select('storage_path, project_id')
      .eq('id', fileId)
      .eq('project_id', projectId)
      .maybeSingle();

    if (error || !driveFile || !driveFile.storage_path) {
      throw new HttpException('Not found', HttpStatus.NOT_FOUND);
    }

    const thumbKey = thumbnailObjectKey(driveFile.storage_path);

    try {
      const { buffer } = await this.b2.getObjectBuffer(
        B2_BUCKETS.DRIVE_FILES,
        thumbKey,
      );
      return new StreamableFile(buffer, {
        type: 'image/jpeg',
        disposition: 'inline',
        length: buffer.length,
      });
    } catch (err: unknown) {
      const name = (err as { name?: string })?.name;
      const status = (err as { $metadata?: { httpStatusCode?: number } })
        ?.$metadata?.httpStatusCode;
      const isNotFound =
        name === 'NoSuchKey' ||
        name === 'NotFound' ||
        status === 404;
      if (!isNotFound) {
        throw err;
      }
      const buf = await readDriveFile(thumbKey);
      if (!buf) {
        throw new HttpException('No thumbnail', HttpStatus.NOT_FOUND);
      }
      return new StreamableFile(buf, {
        type: 'image/jpeg',
        disposition: 'inline',
        length: buf.length,
      });
    }
  }
}
