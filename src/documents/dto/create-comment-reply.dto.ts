import { IsString } from 'class-validator';

export class CreateCommentReplyDto {
  @IsString()
  content!: string;
}
