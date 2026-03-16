import { IsString, IsNotEmpty, IsOptional } from 'class-validator';

export class CreateStageDto {
  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsString()
  @IsOptional()
  color?: string;

  @IsString()
  @IsOptional()
  board_id?: string;
}
