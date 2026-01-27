import { IsString } from 'class-validator';

export class CreateDmDto {
  @IsString()
  user_id!: string;
}
