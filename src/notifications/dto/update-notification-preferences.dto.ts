import { IsOptional, IsBoolean, IsNumber, IsString, IsIn, Min, Max } from 'class-validator';
import { Type } from 'class-transformer';

export class UpdateNotificationPreferencesDto {
  @IsOptional()
  @IsString()
  chat_audio_preference?: 'all' | 'mentions_replies' | 'none';

  @IsOptional()
  @IsBoolean()
  chat_audio_all_messages?: boolean;

  @IsOptional()
  @IsBoolean()
  chat_audio_replies?: boolean;

  @IsOptional()
  @IsBoolean()
  chat_audio_mentions?: boolean;

  @IsOptional()
  @IsBoolean()
  chat_audio_starred_channels?: boolean;

  @IsOptional()
  @IsBoolean()
  chat_audio_direct_messages?: boolean;

  @IsOptional()
  @IsBoolean()
  chat_desktop_enabled?: boolean;

  @IsOptional()
  @IsBoolean()
  notif_chat_mentions?: boolean;

  @IsOptional()
  @IsBoolean()
  notif_payment_requests?: boolean;

  @IsOptional()
  @IsBoolean()
  notif_added_to_card?: boolean;

  @IsOptional()
  @IsBoolean()
  notif_deadline_reminders?: boolean;

  @IsOptional()
  @IsBoolean()
  notif_system_messages?: boolean;

  @IsOptional()
  @IsBoolean()
  notif_payment_confirmations?: boolean;

  @IsOptional()
  @IsBoolean()
  notif_meeting_invitations?: boolean;

  @IsOptional()
  @IsBoolean()
  notif_task_assignments?: boolean;

  @IsOptional()
  @IsBoolean()
  notif_project_updates?: boolean;

  @IsOptional()
  @IsBoolean()
  notif_payment_sent?: boolean;

  @IsOptional()
  @IsBoolean()
  notif_meeting_added?: boolean;

  @IsOptional()
  @IsBoolean()
  email_high_priority?: boolean;

  @IsOptional()
  @IsBoolean()
  email_medium_priority?: boolean;

  @IsOptional()
  @IsBoolean()
  email_low_priority?: boolean;

  @IsOptional()
  @IsIn(['immediate', 'daily', 'weekly', 'never'])
  email_digest_frequency?: 'immediate' | 'daily' | 'weekly' | 'never';

  @IsOptional()
  @IsBoolean()
  email_payment_requests?: boolean;

  @IsOptional()
  @IsBoolean()
  email_added_to_card?: boolean;

  @IsOptional()
  @IsBoolean()
  email_payment_sent?: boolean;

  @IsOptional()
  @IsBoolean()
  email_meeting_added?: boolean;

  @IsOptional()
  @IsBoolean()
  email_system_announcement?: boolean;

  @IsOptional()
  @IsBoolean()
  audio_enabled?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1)
  audio_volume?: number;
}
