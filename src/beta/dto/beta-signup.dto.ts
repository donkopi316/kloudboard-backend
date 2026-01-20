import { IsEmail, IsString, IsNotEmpty, IsOptional } from 'class-validator';

export class BetaSignupDto {
  @IsEmail()
  @IsNotEmpty()
  email!: string;

  @IsString()
  @IsNotEmpty()
  creatorType!: string;

  @IsString()
  @IsNotEmpty()
  website!: string;

  @IsString()
  @IsNotEmpty()
  teamSize!: string;

  @IsString()
  @IsNotEmpty()
  reason!: string;
}
