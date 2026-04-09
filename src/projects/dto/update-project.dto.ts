import { IsString, IsOptional, IsIn } from 'class-validator';

export class UpdateProjectDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  color?: string;

  @IsOptional()
  @IsString()
  icon?: string;

  @IsOptional()
  @IsString()
  logo_url?: string | null;

  /** immediate = Dots per payment; accrual = credit Kloudboard wallet only */
  @IsOptional()
  @IsIn(['immediate', 'accrual'])
  payout_mode?: 'immediate' | 'accrual';
}
