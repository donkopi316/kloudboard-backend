"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ChatService = void 0;
const common_1 = require("@nestjs/common");
const supabase_service_1 = require("../supabase/supabase.service");
let ChatService = class ChatService {
    constructor(supabaseService) {
        this.supabaseService = supabaseService;
    }
    async getInbox(userId) {
        const supabase = this.supabaseService.getClient();
        const { data: inboxItems, error } = await supabase
            .from('chat_inbox')
            .select(`
        *,
        message:chat_messages(*),
        channel:chat_channels(id, name),
        project:projects(id, name)
      `)
            .eq('user_id', userId)
            .order('created_at', { ascending: false });
        if (error) {
            throw new Error(`Failed to fetch chat inbox: ${error.message}`);
        }
        return { items: inboxItems || [] };
    }
    async markAsRead(userId, markAsReadDto) {
        const supabase = this.supabaseService.getClient();
        const { data: inboxItem, error: fetchError } = await supabase
            .from('chat_inbox')
            .select('user_id')
            .eq('id', markAsReadDto.inboxId)
            .single();
        if (fetchError || !inboxItem) {
            throw new common_1.NotFoundException('Inbox item not found');
        }
        if (inboxItem.user_id !== userId) {
            throw new common_1.ForbiddenException('You do not have access to this inbox item');
        }
        const { data, error } = await supabase
            .from('chat_inbox')
            .update({ read: true, updated_at: new Date().toISOString() })
            .eq('id', markAsReadDto.inboxId)
            .select();
        if (error) {
            throw new Error(`Failed to update inbox: ${error.message}`);
        }
        return { success: true, data: data?.[0] };
    }
    async createMessage(userId, createMessageDto) {
        const supabase = this.supabaseService.getClient();
        const { data: channel, error: channelError } = await supabase
            .from('chat_channels')
            .select('id, project_id')
            .eq('id', createMessageDto.channelId)
            .single();
        if (channelError || !channel) {
            throw new common_1.NotFoundException('Channel not found');
        }
        const { data, error } = await supabase
            .from('chat_messages')
            .insert({
            channel_id: createMessageDto.channelId,
            user_id: userId,
            content: createMessageDto.content,
            attachments: createMessageDto.attachments,
            created_at: new Date().toISOString(),
        })
            .select();
        if (error) {
            throw new Error(`Failed to create message: ${error.message}`);
        }
        return { success: true, data: data?.[0] };
    }
};
exports.ChatService = ChatService;
exports.ChatService = ChatService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [supabase_service_1.SupabaseService])
], ChatService);
//# sourceMappingURL=chat.service.js.map