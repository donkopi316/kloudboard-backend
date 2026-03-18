import {
  IsBoolean,
  IsDateString,
  IsInt,
  IsArray,
  IsOptional,
  IsString,
  Min,
  Max,
} from 'class-validator';

export type RecurrenceFrequency = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
export type RecurrenceEndType = 'NEVER' | 'ON_DATE' | 'AFTER_OCCURRENCES';

/**
 * Recurrence input for both calendar events and meetings.
 * Stored as a JSON rule in the DB (see recurrence-utils.ts).
 */
export class RecurrenceInputDto {
  @IsBoolean()
  enabled!: boolean;

  @IsOptional()
  @IsString()
  frequency?: RecurrenceFrequency;

  @IsOptional()
  @IsInt()
  @Min(1)
  interval?: number;

  /**
   * WEEKLY: weekdays to repeat on.
   * 0 = Sunday ... 6 = Saturday (UTC).
   */
  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  byWeekday?: number[];

  /**
   * MONTHLY: day(s) of month to repeat on (1-31).
   */
  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(31, { each: true })
  byMonthDay?: number[];

  @IsOptional()
  @IsString()
  endType?: RecurrenceEndType;

  @IsOptional()
  @IsDateString()
  endDate?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  occurrenceCount?: number;
}

