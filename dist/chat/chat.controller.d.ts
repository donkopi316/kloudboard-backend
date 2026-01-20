import { ChatService } from './chat.service';
import { CreateMessageDto } from './dto/create-message.dto';
import { MarkInboxReadDto } from './dto/mark-inbox-read.dto';
export declare class ChatController {
    private chatService;
    constructor(chatService: ChatService);
    getInbox(req: any): Promise<{
        items: any[];
    }>;
    markAsRead(req: any, markAsReadDto: MarkInboxReadDto): Promise<{
        success: boolean;
        data: any;
    }>;
    createMessage(req: any, createMessageDto: CreateMessageDto): Promise<{
        success: boolean;
        data: any;
    }>;
}
//# sourceMappingURL=chat.controller.d.ts.map