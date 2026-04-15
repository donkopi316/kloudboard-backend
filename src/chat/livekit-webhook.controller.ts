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
        // Room name format: voice_{channelId}
        const channelId = event.room.name.replace('voice_', '');
        const userId = event.participant.identity;

        const supabase = this.supabaseService.getServiceClient();
        await supabase
          .from('voice_participants')
          .delete()
          .eq('channel_id', channelId)
          .eq('user_id', userId);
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
