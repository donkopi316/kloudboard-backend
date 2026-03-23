import { IsEmail, IsIn, IsOptional, IsString } from 'class-validator';

export class InviteTeamMemberDto {
  @IsEmail()
  email!: string;


  @IsString()
  @IsIn(['member', 'guest'])
  user_type!: string;


  @IsOptional()
  permissions?: unknown;
}

