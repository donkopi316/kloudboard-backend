import { Allow, IsOptional } from 'class-validator';

export class UpdateTeamPayoutConfigDto {
  @IsOptional()
  @Allow()
  config?: unknown;

  @IsOptional()
  @Allow()
  configs?: unknown;
}
