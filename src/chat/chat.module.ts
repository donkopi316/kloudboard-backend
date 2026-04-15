import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ChatController } from './chat.controller';
import { ProjectsChatController } from './projects-chat.controller';
import { VoiceChannelController } from './voice.controller';
import { LivekitWebhookController } from './livekit-webhook.controller';
import { ChatService } from './chat.service';
import { ChatAccessService } from './chat-access.service';
import { ChatInboxService } from './chat-inbox.service';
import { ChatChannelsService } from './chat-channels.service';
import { ChatCategoriesService } from './chat-categories.service';
import { ChatMessagesService } from './chat-messages.service';
import { ChatPinsService } from './chat-pins.service';
import { ChatReactionsService } from './chat-reactions.service';
import { ChatMetadataService } from './chat-metadata.service';
import { LivekitService } from './livekit.service';
import { SupabaseModule } from '../supabase/supabase.module';
import { StorageModule } from '../storage/storage.module';

@Module({
  imports: [SupabaseModule, StorageModule, ConfigModule],
  controllers: [
    ChatController,
    ProjectsChatController,
    VoiceChannelController,
    LivekitWebhookController,
  ],
  providers: [
    ChatAccessService,
    ChatInboxService,
    ChatCategoriesService,
    ChatChannelsService,
    ChatMessagesService,
    ChatPinsService,
    ChatReactionsService,
    ChatMetadataService,
    ChatService,
    LivekitService,
  ],
  exports: [ChatService],
})
export class ChatModule {}
