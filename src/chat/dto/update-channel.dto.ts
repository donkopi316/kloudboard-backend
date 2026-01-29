import { IsOptional, IsString, MaxLength, ValidateIf } from 'class-validator';

export class UpdateChannelDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  name?: string;

  @IsOptional()
  @ValidateIf((_o, v) => v != null)
  @IsString()
  description?: string | null;
}
