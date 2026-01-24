import {
  Controller,
  Post,
  UseGuards,
  Request,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { UploadsService } from './uploads.service';

@Controller('api/uploads')
@UseGuards(SupabaseAuthGuard)
export class UploadsController {
  constructor(private uploadsService: UploadsService) { }

  @Post('avatar')
  @UseInterceptors(FileInterceptor('file'))
  async uploadAvatar(@Request() req: any, @UploadedFile() file: any) {
    if (!file) {
      throw new BadRequestException('No file provided');
    }

    try {
      return await this.uploadsService.uploadAvatar(req.user.userId, file);
    } catch (error) {
      if (error instanceof BadRequestException) {
        throw error;
      }
      const message =
        error instanceof Error ? error.message : 'Failed to upload avatar';
      throw new HttpException(message, HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }
}
