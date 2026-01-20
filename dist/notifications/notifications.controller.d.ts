import { NotificationsService } from './notifications.service';
import { UpdateNotificationPreferencesDto } from './dto/update-notification-preferences.dto';
export declare class NotificationsController {
    private notificationsService;
    constructor(notificationsService: NotificationsService);
    getNotifications(req: any, limit?: string, offset?: string, bypassRLS?: string): Promise<{
        notifications: any[];
        count: number;
        limit: number;
        offset: number;
    }>;
    getUnreadCount(req: any, bypassRLS?: string): Promise<{
        unreadCount: number;
    }>;
    markAsRead(notificationId: string, req: any, bypassRLS?: string): Promise<{
        success: boolean;
        data: any;
    }>;
    markAllAsRead(req: any, bypassRLS?: string): Promise<{
        success: boolean;
    }>;
    getPreferences(req: any, bypassRLS?: string): Promise<{
        preferences: any;
    }>;
    updatePreferences(req: any, updatePreferencesDto: UpdateNotificationPreferencesDto, bypassRLS?: string): Promise<{
        success: boolean;
        data: any;
    }>;
}
//# sourceMappingURL=notifications.controller.d.ts.map