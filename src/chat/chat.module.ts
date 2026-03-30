import { Module } from '@nestjs/common';
import { ChatController } from './chat.controller';
import { ProjectsChatController } from './projects-chat.controller';
import { ChatService } from './chat.service';
import { ChatAccessService } from './chat-access.service';
import { ChatInboxService } from './chat-inbox.service';
import { ChatChannelsService } from './chat-channels.service';
import { ChatCategoriesService } from './chat-categories.service';
import { ChatMessagesService } from './chat-messages.service';
import { ChatPinsService } from './chat-pins.service';
import { ChatReactionsService } from './chat-reactions.service';
import { ChatMetadataService } from './chat-metadata.service';
import { SupabaseModule } from '../supabase/supabase.module';
import { StorageModule } from '../storage/storage.module';

@Module({
  imports: [SupabaseModule, StorageModule],
  controllers: [ChatController, ProjectsChatController],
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
  ],
  exports: [ChatService],
})
export class ChatModule {}
