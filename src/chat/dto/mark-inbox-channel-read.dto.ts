import { IsString } from 'class-validator';

export class MarkInboxChannelReadDto {
  @IsString()
  channel_id!: string;
}
