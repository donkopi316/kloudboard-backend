import { IsString, IsDateString, IsOptional } from 'class-validator';

export class CreateMeetingDto {
  @IsString()
  title!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsDateString()
  scheduledFor!: string;

  @IsOptional()
  @IsString()
  googleMeetUrl?: string;
}
