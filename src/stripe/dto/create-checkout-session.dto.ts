import { IsString, IsIn, IsUUID, ValidateIf } from 'class-validator';

export class CreateCheckoutSessionDto {
  @IsString()
  @IsIn(['pro', 'storage'])
  type!: 'pro' | 'storage';

  @ValidateIf((o) => o.type === 'pro')
  @IsString()
  @IsIn(['monthly', 'annual'])
  interval?: 'monthly' | 'annual';

  // Pro is billed per-workspace. Frontend must send the id of the project
  // being upgraded so the backend can verify ownership and scope the
  // Stripe subscription to that workspace.
  @ValidateIf((o) => o.type === 'pro')
  @IsUUID()
  workspaceId?: string;

  @ValidateIf((o) => o.type === 'storage')
  @IsString()
  @IsIn(['1tb', '2tb', '3tb', '4tb', '5tb', '10tb'])
  tier?: string;
}
