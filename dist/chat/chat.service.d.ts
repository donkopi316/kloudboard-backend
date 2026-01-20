import { SupabaseService } from '../supabase/supabase.service';
import { CreateMessageDto } from './dto/create-message.dto';
import { MarkInboxReadDto } from './dto/mark-inbox-read.dto';
export declare class ChatService {
    private supabaseService;
    constructor(supabaseService: SupabaseService);
    getInbox(userId: string): Promise<{
        items: any[];
    }>;
    markAsRead(userId: string, markAsReadDto: MarkInboxReadDto): Promise<{
        success: boolean;
        data: any;
    }>;
    createMessage(userId: string, createMessageDto: CreateMessageDto): Promise<{
        success: boolean;
        data: any;
    }>;
}
//# sourceMappingURL=chat.service.d.ts.map