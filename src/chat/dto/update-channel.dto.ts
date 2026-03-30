import {
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateIf,
  IsUUID,
} from 'class-validator';

export class UpdateChannelDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  name?: string;

  @IsOptional()
  @ValidateIf((_o, v) => v != null)
  @IsString()
  description?: string | null;

  /** Omit to leave unchanged; set null to uncategorize (owners only). */
  @IsOptional()
  @ValidateIf((_o, v) => v != null)
  @IsUUID()
  category_id?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  sidebar_position?: number;
}
