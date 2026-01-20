export declare class UpdateNotificationPreferencesDto {
    chat_audio_preference?: 'all' | 'mentions_replies' | 'none';
    chat_audio_all_messages?: boolean;
    chat_audio_replies?: boolean;
    chat_audio_mentions?: boolean;
    chat_audio_starred_channels?: boolean;
    chat_audio_direct_messages?: boolean;
    chat_desktop_enabled?: boolean;
    notif_chat_mentions?: boolean;
    notif_payment_requests?: boolean;
    notif_added_to_card?: boolean;
    notif_deadline_reminders?: boolean;
    notif_system_messages?: boolean;
    notif_payment_confirmations?: boolean;
    notif_meeting_invitations?: boolean;
    notif_task_assignments?: boolean;
    notif_project_updates?: boolean;
    notif_payment_sent?: boolean;
    notif_meeting_added?: boolean;
    email_high_priority?: boolean;
    email_medium_priority?: boolean;
    email_low_priority?: boolean;
    email_digest_frequency?: 'immediate' | 'daily' | 'weekly' | 'never';
    email_payment_requests?: boolean;
    email_added_to_card?: boolean;
    email_payment_sent?: boolean;
    email_meeting_added?: boolean;
    email_system_announcement?: boolean;
    audio_enabled?: boolean;
    audio_volume?: number;
}
//# sourceMappingURL=update-notification-preferences.dto.d.ts.map