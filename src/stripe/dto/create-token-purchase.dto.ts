import { IsString, IsIn } from 'class-validator';

export class CreateTokenPurchaseDto {
  @IsString()
  @IsIn(['10k', '50k', '250k', '1m'])
  pack!: '10k' | '50k' | '250k' | '1m';
}
