import { Controller, Post, Get, Body, Param, Request, UseGuards } from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { VoiceService } from './voice.service';

@Controller('api')
@UseGuards(SupabaseAuthGuard)
export class VoiceController {
  constructor(private readonly voiceService: VoiceService) {}

  @Post('voice/transcribe')
  async transcribe(@Body() body: { fileUrl: string; messageId?: string; reviewId?: string }) {
    const { transcription } = await this.voiceService.transcribe(body.fileUrl);

    if (body.messageId) {
      await this.voiceService.updateMessageTranscription(body.messageId, transcription);
    }
    if (body.reviewId) {
      await this.voiceService.updateReviewTranscription(body.reviewId, transcription);
    }

    return { transcription };
  }

  @Post('projects/:projectId/drive/files/:fileId/transcribe')
  async startFileTranscription(
    @Param('projectId') projectId: string,
    @Param('fileId') fileId: string,
  ) {
    const transcription = await this.voiceService.startFileTranscription(fileId, projectId);
    return { transcription };
  }

  @Get('projects/:projectId/drive/files/:fileId/transcription')
  async getFileTranscription(
    @Param('fileId') fileId: string,
  ) {
    const transcription = await this.voiceService.getFileTranscription(fileId);
    return { transcription };
  }
}
