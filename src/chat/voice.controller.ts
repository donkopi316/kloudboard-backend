import {
  Controller,
  Post,
  Patch,
  Param,
  Body,
  UseGuards,
  Request,
  HttpException,
  HttpStatus,
  ForbiddenException,
} from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { ChatAccessService } from './chat-access.service';
import { LivekitService } from './livekit.service';
import { SupabaseService } from '../supabase/supabase.service';

@Controller('api/projects/:projectId/chat/channels/:channelId/voice')
@UseGuards(SupabaseAuthGuard)
export class VoiceChannelController {
  constructor(
    private chatAccessService: ChatAccessService,
    private livekitService: LivekitService,
    private supabaseService: SupabaseService,
  ) {}

  @Post('join')
  async joinVoiceChannel(
    @Param('projectId') projectId: string,
    @Param('channelId') channelId: string,
    @Request() req: any,
  ) {
    const userId = req.user.userId;
    const supabase = this.supabaseService.getServiceClient();

    // Verify project access
    await this.chatAccessService.verifyProjectAccess(projectId, userId);

    // Verify channel exists and is a voice channel
    const { data: channel, error: channelError } = await supabase
      .from('chat_channels')
      .select('id, type, name, project_id')
      .eq('id', channelId)
      .eq('project_id', projectId)
      .single();

    if (channelError || !channel) {
      throw new HttpException('Channel not found', HttpStatus.NOT_FOUND);
    }

    if (channel.type !== 'voice') {
      throw new HttpException(
        'Channel is not a voice channel',
        HttpStatus.BAD_REQUEST,
      );
    }

    // Get user info for participant name
    const { data: profile } = await supabase
      .from('profiles')
      .select('full_name, email')
      .eq('id', userId)
      .single();

    const participantName =
      profile?.full_name || profile?.email || 'Unknown User';

    // Upsert into voice_participants (handles reconnect gracefully)
    const { error: upsertError } = await supabase
      .from('voice_participants')
      .upsert(
        {
          channel_id: channelId,
          user_id: userId,
          is_muted: false,
          is_deafened: false,
          joined_at: new Date().toISOString(),
        },
        { onConflict: 'channel_id,user_id' },
      );

    if (upsertError) {
      throw new HttpException(
        'Failed to join voice channel',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    // Generate LiveKit token
    const roomName = `voice_${channelId}`;
    const token = await this.livekitService.generateToken(
      userId,
      roomName,
      participantName,
    );

    return {
      success: true,
      token,
      livekit_url: this.livekitService.livekitUrl,
      room_name: roomName,
    };
  }

  @Post('leave')
  async leaveVoiceChannel(
    @Param('projectId') projectId: string,
    @Param('channelId') channelId: string,
    @Request() req: any,
  ) {
    const userId = req.user.userId;
    const supabase = this.supabaseService.getServiceClient();

    await this.chatAccessService.verifyProjectAccess(projectId, userId);

    const { error } = await supabase
      .from('voice_participants')
      .delete()
      .eq('channel_id', channelId)
      .eq('user_id', userId);

    if (error) {
      throw new HttpException(
        'Failed to leave voice channel',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    return { success: true };
  }

  @Patch('state')
  async updateVoiceState(
    @Param('projectId') projectId: string,
    @Param('channelId') channelId: string,
    @Request() req: any,
    @Body() body: { is_muted?: boolean; is_deafened?: boolean },
  ) {
    const userId = req.user.userId;
    const supabase = this.supabaseService.getServiceClient();

    await this.chatAccessService.verifyProjectAccess(projectId, userId);

    const updates: Record<string, boolean> = {};
    if (body.is_muted !== undefined) updates.is_muted = body.is_muted;
    if (body.is_deafened !== undefined) updates.is_deafened = body.is_deafened;

    if (Object.keys(updates).length === 0) {
      return { success: true };
    }

    const { error } = await supabase
      .from('voice_participants')
      .update(updates)
      .eq('channel_id', channelId)
      .eq('user_id', userId);

    if (error) {
      throw new HttpException(
        'Failed to update voice state',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    return { success: true };
  }
}
