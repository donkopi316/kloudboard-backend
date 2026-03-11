import { IsString, IsOptional } from 'class-validator';

export class CreateCommentDto {
  @IsString()
  markId!: string;

  @IsString()
  content!: string;

  @IsOptional()
  @IsString()
  quotedText?: string;
}
