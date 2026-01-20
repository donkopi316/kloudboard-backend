import { IsEmail, IsOptional, IsString } from 'class-validator';

export class InviteTeamMemberDto {
  @IsEmail()
  email!: string;


  @IsString()
  user_type!: string;


  @IsOptional()
  permissions?: unknown;
}

