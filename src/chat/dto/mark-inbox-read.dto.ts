import { IsString } from 'class-validator';

export class MarkInboxReadDto {
  @IsString()
  inboxId!: string;
}
