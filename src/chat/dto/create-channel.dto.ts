import { IsString, IsOptional, IsArray, IsUUID } from 'class-validator';

export class CreateChannelDto {
  @IsString()
  name!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsUUID()
  category_id?: string;

  @IsArray()
  @IsString({ each: true })
  member_ids!: string[];
}
