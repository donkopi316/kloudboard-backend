import { IsString, IsNotEmpty } from 'class-validator';

export class ApproveMemoryDto {
  @IsString()
  @IsNotEmpty()
  memoryId!: string;

  @IsString()
  @IsNotEmpty()
  action!: 'approve' | 'reject';
}
