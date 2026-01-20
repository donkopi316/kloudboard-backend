import { SupabaseService } from '../supabase/supabase.service';
import { UpdateNotificationPreferencesDto } from './dto/update-notification-preferences.dto';
export declare class NotificationsService {
    private supabaseService;
    constructor(supabaseService: SupabaseService);
    getNotifications(userId: string, limit?: number, offset?: number, bypassRLS?: boolean): Promise<{
        notifications: any[];
        count: number;
        limit: number;
        offset: number;
    }>;
    getUnreadCount(userId: string, bypassRLS?: boolean): Promise<{
        unreadCount: number;
    }>;
    markAsRead(userId: string, notificationId: string, bypassRLS?: boolean): Promise<{
        success: boolean;
        data: any;
    }>;
    markAllAsRead(userId: string, bypassRLS?: boolean): Promise<{
        success: boolean;
    }>;
    getPreferences(userId: string, accessToken?: string, bypassRLS?: boolean): Promise<{
        preferences: any;
    }>;
    updatePreferences(userId: string, updatePreferencesDto: UpdateNotificationPreferencesDto, bypassRLS?: boolean): Promise<{
        success: boolean;
        data: any;
    }>;
}
//# sourceMappingURL=notifications.service.d.ts.map