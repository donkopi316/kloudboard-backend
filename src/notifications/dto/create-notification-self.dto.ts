import { IsString, IsOptional, IsIn } from 'class-validator';

export const SELF_NOTIFICATION_TYPES = ['event_created', 'meeting_created'] as const;

export class CreateNotificationSelfDto {
  @IsIn(SELF_NOTIFICATION_TYPES)
  type!: (typeof SELF_NOTIFICATION_TYPES)[number];

  @IsString()
  title!: string;

  @IsString()
  message!: string;

  @IsOptional()
  @IsString()
  link?: string | null;

  @IsOptional()
  metadata?: Record<string, unknown>;
}
