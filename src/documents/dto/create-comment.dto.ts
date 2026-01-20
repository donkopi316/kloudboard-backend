import { IsString } from 'class-validator';

export class CreateCommentDto {
  @IsString()
  markId!: string;

  @IsString()
  content!: string;
}
