import { IsString, MaxLength } from 'class-validator';

export class CreateChannelCategoryDto {
  @IsString()
  @MaxLength(120)
  name!: string;
}
