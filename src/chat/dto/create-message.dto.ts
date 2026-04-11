import { IsString, IsOptional, IsArray, IsObject, IsIn } from 'class-validator';

export class CreateMessageDto {
  @IsString()
  channelId!: string;

  @IsString()
  content!: string;

  @IsOptional()
  @IsArray()
  attachments?: string[];

  @IsOptional()
  @IsString()
  parent_id?: string;

  @IsOptional()
  @IsString()
  client_id?: string;

  @IsOptional()
  @IsString()
  @IsIn(['text', 'attachment', 'gif', 'voice'])
  type?: string;

  @IsOptional()
  @IsObject()
  voice_metadata?: {
    url: string;
    duration: number;
    transcription?: string | null;
  };
}
