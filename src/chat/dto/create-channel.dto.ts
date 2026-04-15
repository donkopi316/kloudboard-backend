import { IsString, IsOptional, IsArray, IsUUID, IsIn } from 'class-validator';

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

  @IsOptional()
  @IsIn(['channel', 'voice'])
  type?: 'channel' | 'voice';
}
