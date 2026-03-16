import { IsString, IsOptional, IsArray } from 'class-validator';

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
}
