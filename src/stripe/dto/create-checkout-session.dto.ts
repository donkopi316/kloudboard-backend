import { IsString, IsIn, ValidateIf } from 'class-validator';

export class CreateCheckoutSessionDto {
  @IsString()
  @IsIn(['pro', 'storage'])
  type!: 'pro' | 'storage';

  @ValidateIf((o) => o.type === 'pro')
  @IsString()
  @IsIn(['monthly', 'annual'])
  interval?: 'monthly' | 'annual';

  @ValidateIf((o) => o.type === 'storage')
  @IsString()
  @IsIn(['1tb', '2tb', '3tb', '4tb', '5tb', '10tb'])
  tier?: string;
}
