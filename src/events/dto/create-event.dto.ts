import { Type } from 'class-transformer';
import { IsBoolean, IsDateString, IsOptional, IsString, ValidateNested } from 'class-validator';
import { RecurrenceInputDto } from '../../common/recurrence.dto';

export class CreateEventDto {
  @IsString()
  title!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsDateString()
  startTime!: string;

  @IsDateString()
  endTime!: string;

  @IsOptional()
  @IsString()
  location?: string;

  @IsOptional()
  @IsString()
  type?: string;

  @IsOptional()
  @IsString()
  color?: string;

  @IsOptional()
  @IsBoolean()
  allDay?: boolean;

  /**
   * When enabled, the backend will treat the event as a recurring series and
   * expand virtual occurrences in list endpoints.
   */
  @IsOptional()
  @ValidateNested()
  @Type(() => RecurrenceInputDto)
  recurrence?: RecurrenceInputDto;
}
