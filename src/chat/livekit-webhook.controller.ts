import {
  Controller,
  Post,
  Request,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { WebhookReceiver } from 'livekit-server-sdk';
import { SupabaseService } from '../supabase/supabase.service';

@Controller('api/webhooks/livekit')
export class LivekitWebhookController {
  private receiver: WebhookReceiver;

  constructor(
    private configService: ConfigService,
    private supabaseService: SupabaseService,
  ) {
    const apiKey = this.configService.get<string>('LIVEKIT_API_KEY', '');
    const apiSecret = this.configService.get<string>('LIVEKIT_API_SECRET', '');
    this.receiver = new WebhookReceiver(apiKey, apiSecret);
  }

  @Post()
  async handleWebhook(@Request() req: any) {
    try {
      const body =
        typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
      const authHeader = req.headers['authorization'] || '';
      const event = await this.receiver.receive(body, authHeader);

      if (
        event.event === 'participant_left' &&
        event.room?.name &&
        event.participant?.identity
      ) {
        const roomName = event.room.name;
        const userId = event.participant.identity;
        const supabase = this.supabaseService.getServiceClient();

        if (roomName.startsWith('dm_call_')) {
          // DM call room: dm_call_{channelId}
          const channelId = roomName.replace('dm_call_', '');

          await supabase
            .from('voice_participants')
            .delete()
            .eq('channel_id', channelId)
            .eq('user_id', userId);

          // Check remaining participants in the room
          const { data: remaining } = await supabase
            .from('voice_participants')
            .select('user_id')
            .eq('channel_id', channelId);

          const remainingCount = remaining?.length ?? 0;

          // If 0 or 1 participants left, end active calls only.
          // Don't touch ringing calls — during ringing only the caller is
          // in the room, so participant_left would kill it immediately.
          // The 30-second cleanup interval handles ringing timeouts.
          if (remainingCount <= 1) {
            await supabase
              .from('dm_calls')
              .update({
                status: 'ended',
                ended_at: new Date().toISOString(),
              })
              .eq('channel_id', channelId)
              .eq('status', 'active');

            // Clean up any remaining participant
            if (remainingCount === 1) {
              await supabase
                .from('voice_participants')
                .delete()
                .eq('channel_id', channelId);
            }
          }
        } else {
          // Regular voice channel: voice_{channelId}
          const channelId = roomName.replace('voice_', '');

          await supabase
            .from('voice_participants')
            .delete()
            .eq('channel_id', channelId)
            .eq('user_id', userId);
        }
      }

      return { received: true };
    } catch (err) {
      throw new HttpException(
        'Invalid webhook',
        HttpStatus.UNAUTHORIZED,
      );
    }
  }
}
