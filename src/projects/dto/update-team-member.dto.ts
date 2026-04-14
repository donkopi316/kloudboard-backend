import { Allow, IsOptional, IsString } from 'class-validator';

/** Required so global ValidationPipe does not strip `permissions` from the body. */
export class UpdateTeamMemberDto {
  @IsOptional()
  @IsString()
  role_tier?: string;

  @IsOptional()
  @Allow()
  permissions?: Record<string, unknown>;
}
