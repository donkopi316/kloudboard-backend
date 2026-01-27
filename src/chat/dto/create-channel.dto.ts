import { IsString, IsOptional, IsArray } from 'class-validator';

export class CreateChannelDto {
  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsArray()
  @IsString({ each: true })
  member_ids!: string[];
}
