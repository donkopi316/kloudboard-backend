import { IsString, IsOptional, IsNumber } from 'class-validator';

export class UpdateStageDto {
  @IsString()
  @IsOptional()
  name?: string;

  @IsString()
  @IsOptional()
  color?: string;

  @IsNumber()
  @IsOptional()
  order_index?: number;
}
