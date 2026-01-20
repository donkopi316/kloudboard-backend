import { IsEmail, IsOptional } from 'class-validator';

export class BetaStatusQueryDto {
  @IsOptional()
  @IsEmail()
  email?: string;
}
