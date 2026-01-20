import { IsString } from 'class-validator';

export class CallBackDto {
  @IsString()
  code!: string;
}
