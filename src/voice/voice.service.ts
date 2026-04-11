import { Injectable, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SupabaseService } from '../supabase/supabase.service';
import Groq from 'groq-sdk';

export interface TranscriptionSegment {
  start: number;
  end: number;
  text: string;
}

export interface FileTranscription {
  id: string;
  file_id: string;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  segments: TranscriptionSegment[];
  full_text: string;
  language: string | null;
  created_at: string;
  updated_at: string;
}

@Injectable()
export class VoiceService {
  private readonly groq: Groq | null;

  constructor(
    private readonly configService: ConfigService,
    private readonly supabaseService: SupabaseService,
  ) {
    const apiKey = this.configService.get<string>('GROQ_API_KEY')?.trim();
    this.groq = apiKey ? new Groq({ apiKey }) : null;
  }

  private ensureGroq(): Groq {
    if (!this.groq) {
      throw new BadRequestException('Transcription service not configured (set GROQ_API_KEY)');
    }
    return this.groq;
  }

  private async downloadAudio(fileUrl: string): Promise<Buffer> {
    const response = await fetch(fileUrl);
    if (!response.ok) {
      throw new BadRequestException(`Failed to download audio file: ${response.status}`);
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > 25 * 1024 * 1024) {
      throw new BadRequestException('Audio file exceeds 25MB limit');
    }
    return buffer;
  }

  // --- Voice note transcription (chat messages & reviews) ---

  async transcribe(fileUrl: string): Promise<{ transcription: string }> {
    const groq = this.ensureGroq();
    const buffer = await this.downloadAudio(fileUrl);
    const file = new File([buffer], 'voice.webm', { type: 'audio/webm' });

    const result = await groq.audio.transcriptions.create({
      model: 'whisper-large-v3',
      file,
    });

    return { transcription: result.text };
  }

  async updateMessageTranscription(messageId: string, transcription: string): Promise<void> {
    const supabase = this.supabaseService.getServiceClient();
    const { data: msg } = await supabase
      .from('channel_messages')
      .select('voice_metadata')
      .eq('id', messageId)
      .maybeSingle();

    if (msg?.voice_metadata) {
      await supabase
        .from('channel_messages')
        .update({
          voice_metadata: { ...msg.voice_metadata, transcription },
        })
        .eq('id', messageId);
    }
  }

  async updateReviewTranscription(reviewId: string, transcription: string): Promise<void> {
    const supabase = this.supabaseService.getServiceClient();
    await supabase
      .from('file_reviews')
      .update({ voice_transcription: transcription })
      .eq('id', reviewId);
  }

  // --- File-level transcription (video/audio files) ---

  async getFileTranscription(fileId: string): Promise<FileTranscription | null> {
    const supabase = this.supabaseService.getServiceClient();
    const { data } = await supabase
      .from('file_transcriptions')
      .select('*')
      .eq('file_id', fileId)
      .maybeSingle();

    return data as FileTranscription | null;
  }

  async startFileTranscription(fileId: string, projectId: string): Promise<FileTranscription> {
    const supabase = this.supabaseService.getServiceClient();

    // Check for existing transcription
    const existing = await this.getFileTranscription(fileId);
    if (existing && (existing.status === 'completed' || existing.status === 'pending' || existing.status === 'processing')) {
      return existing;
    }

    // Delete failed record if it exists so we can retry
    if (existing?.status === 'failed') {
      await supabase.from('file_transcriptions').delete().eq('id', existing.id);
    }

    // Create pending record
    const { data: record, error } = await supabase
      .from('file_transcriptions')
      .insert({
        file_id: fileId,
        status: 'pending',
        segments: [],
        full_text: '',
      })
      .select()
      .single();

    if (error) {
      throw new BadRequestException(`Failed to create transcription record: ${error.message}`);
    }

    // Process async — don't await
    this.processFileTranscription(record.id, fileId, projectId).catch((err) => {
      console.error('[Voice] File transcription failed:', err.message);
    });

    return record as FileTranscription;
  }

  private async processFileTranscription(transcriptionId: string, fileId: string, projectId: string): Promise<void> {
    const groq = this.ensureGroq();
    const supabase = this.supabaseService.getServiceClient();

    // Mark as processing
    await supabase
      .from('file_transcriptions')
      .update({ status: 'processing', updated_at: new Date().toISOString() })
      .eq('id', transcriptionId);

    try {
      // Get file storage path
      const { data: file } = await supabase
        .from('drive_files')
        .select('storage_path, mime_type, name')
        .eq('id', fileId)
        .eq('project_id', projectId)
        .single();

      if (!file?.storage_path) {
        throw new Error('File not found or missing storage path');
      }

      // Download from B2 — construct the URL from storage path
      const b2Endpoint = this.configService.get<string>('B2_ENDPOINT')?.trim();
      const bucketName = 'kloudboard-drive-files';
      const fileUrl = `${b2Endpoint}${bucketName}/${file.storage_path}`;

      const buffer = await this.downloadAudio(fileUrl);

      // Determine file extension from mime type or name
      const ext = file.name?.split('.').pop()?.toLowerCase() || 'webm';
      const mimeType = file.mime_type || 'audio/webm';
      const audioFile = new File([buffer], `audio.${ext}`, { type: mimeType });

      const result = await groq.audio.transcriptions.create({
        model: 'whisper-large-v3',
        file: audioFile,
        response_format: 'verbose_json',
        timestamp_granularities: ['segment'],
      });

      const segments: TranscriptionSegment[] = ((result as any).segments || []).map((s: any) => ({
        start: s.start,
        end: s.end,
        text: s.text.trim(),
      }));

      const fullText = segments.map((s) => s.text).join(' ');

      await supabase
        .from('file_transcriptions')
        .update({
          status: 'completed',
          segments,
          full_text: fullText,
          language: (result as any).language || null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', transcriptionId);
    } catch (err: any) {
      await supabase
        .from('file_transcriptions')
        .update({
          status: 'failed',
          updated_at: new Date().toISOString(),
        })
        .eq('id', transcriptionId);
      throw err;
    }
  }
}
