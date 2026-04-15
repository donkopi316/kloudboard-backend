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
  Logger,
} from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { ChatAccessService } from './chat-access.service';
import { LivekitService } from './livekit.service';
import { SupabaseService } from '../supabase/supabase.service';

@Controller('api/projects/:projectId/chat/channels/:channelId/voice')
@UseGuards(SupabaseAuthGuard)
export class VoiceChannelController {
  private readonly logger = new Logger(VoiceChannelController.name);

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

  // ── DM Call Endpoints ──────────────────────────────────────────────

  @Post('call')
  async initiateDmCall(
    @Param('projectId') projectId: string,
    @Param('channelId') channelId: string,
    @Request() req: any,
  ) {
    const userId = req.user.userId;
    const supabase = this.supabaseService.getServiceClient();

    await this.chatAccessService.verifyProjectAccess(projectId, userId);

    // Verify channel exists and is a DM channel
    const { data: channel, error: channelError } = await supabase
      .from('chat_channels')
      .select('id, type, project_id')
      .eq('id', channelId)
      .eq('project_id', projectId)
      .single();

    if (channelError || !channel) {
      throw new HttpException('Channel not found', HttpStatus.NOT_FOUND);
    }

    if (channel.type !== 'dm') {
      throw new HttpException(
        'Channel is not a DM channel',
        HttpStatus.BAD_REQUEST,
      );
    }

    // Find the other member in the DM channel
    const { data: members, error: membersError } = await supabase
      .from('channel_members')
      .select('user_id')
      .eq('channel_id', channelId);

    if (membersError || !members || members.length < 2) {
      throw new HttpException(
        'Could not find DM members',
        HttpStatus.BAD_REQUEST,
      );
    }

    const recipientId = members.find((m) => m.user_id !== userId)?.user_id;
    if (!recipientId) {
      throw new HttpException(
        'Could not find recipient',
        HttpStatus.BAD_REQUEST,
      );
    }

    // Check no active/ringing call exists on this channel
    const { data: existingCall } = await supabase
      .from('dm_calls')
      .select('id')
      .eq('channel_id', channelId)
      .in('status', ['ringing', 'active'])
      .limit(1)
      .maybeSingle();

    if (existingCall) {
      throw new HttpException(
        'A call is already in progress on this channel',
        HttpStatus.CONFLICT,
      );
    }

    // Insert dm_call
    const { data: call, error: callError } = await supabase
      .from('dm_calls')
      .insert({
        channel_id: channelId,
        caller_id: userId,
        recipient_id: recipientId,
        status: 'ringing',
      })
      .select()
      .single();

    if (callError || !call) {
      throw new HttpException(
        'Failed to create call',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    // Get caller profile for participant name
    const { data: profile } = await supabase
      .from('profiles')
      .select('full_name, email')
      .eq('id', userId)
      .single();

    const participantName =
      profile?.full_name || profile?.email || 'Unknown User';

    const roomName = `dm_call_${channelId}`;
    const token = await this.livekitService.generateToken(
      userId,
      roomName,
      participantName,
    );

    // Upsert voice_participants for caller
    await supabase.from('voice_participants').upsert(
      {
        channel_id: channelId,
        user_id: userId,
        is_muted: false,
        is_deafened: false,
        joined_at: new Date().toISOString(),
      },
      { onConflict: 'channel_id,user_id' },
    );

    return {
      success: true,
      token,
      livekit_url: this.livekitService.livekitUrl,
      room_name: roomName,
      call_id: call.id,
    };
  }

  @Post('accept')
  async acceptDmCall(
    @Param('projectId') projectId: string,
    @Param('channelId') channelId: string,
    @Request() req: any,
  ) {
    const userId = req.user.userId;
    const supabase = this.supabaseService.getServiceClient();

    await this.chatAccessService.verifyProjectAccess(projectId, userId);

    // Find ringing call where this user is the recipient
    const { data: call, error: callError } = await supabase
      .from('dm_calls')
      .select('id, caller_id')
      .eq('channel_id', channelId)
      .eq('recipient_id', userId)
      .eq('status', 'ringing')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (callError || !call) {
      throw new HttpException(
        'No ringing call found',
        HttpStatus.NOT_FOUND,
      );
    }

    // Update to active
    const { error: updateError } = await supabase
      .from('dm_calls')
      .update({
        status: 'active',
        started_at: new Date().toISOString(),
      })
      .eq('id', call.id);

    if (updateError) {
      throw new HttpException(
        'Failed to accept call',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    // Get recipient profile for participant name
    const { data: profile } = await supabase
      .from('profiles')
      .select('full_name, email')
      .eq('id', userId)
      .single();

    const participantName =
      profile?.full_name || profile?.email || 'Unknown User';

    const roomName = `dm_call_${channelId}`;
    const token = await this.livekitService.generateToken(
      userId,
      roomName,
      participantName,
    );

    // Upsert voice_participants for recipient
    await supabase.from('voice_participants').upsert(
      {
        channel_id: channelId,
        user_id: userId,
        is_muted: false,
        is_deafened: false,
        joined_at: new Date().toISOString(),
      },
      { onConflict: 'channel_id,user_id' },
    );

    return {
      success: true,
      token,
      livekit_url: this.livekitService.livekitUrl,
      room_name: roomName,
    };
  }

  @Post('decline')
  async declineDmCall(
    @Param('projectId') projectId: string,
    @Param('channelId') channelId: string,
    @Request() req: any,
    @Body() body: { action: 'decline' | 'cancel' | 'end' },
  ) {
    const userId = req.user.userId;
    const supabase = this.supabaseService.getServiceClient();

    await this.chatAccessService.verifyProjectAccess(projectId, userId);

    const { action } = body;

    if (!action || !['decline', 'cancel', 'end'].includes(action)) {
      throw new HttpException(
        'Invalid action. Must be decline, cancel, or end',
        HttpStatus.BAD_REQUEST,
      );
    }

    const now = new Date().toISOString();

    if (action === 'decline') {
      // Recipient declines a ringing call
      const { data: call, error: findError } = await supabase
        .from('dm_calls')
        .select('id')
        .eq('channel_id', channelId)
        .eq('recipient_id', userId)
        .eq('status', 'ringing')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (findError || !call) {
        throw new HttpException(
          'No ringing call found to decline',
          HttpStatus.NOT_FOUND,
        );
      }

      const { error: updateError } = await supabase
        .from('dm_calls')
        .update({ status: 'declined', ended_at: now })
        .eq('id', call.id);

      if (updateError) {
        throw new HttpException(
          'Failed to decline call',
          HttpStatus.INTERNAL_SERVER_ERROR,
        );
      }
    } else if (action === 'cancel') {
      // Caller cancels their outgoing ringing call
      const { data: call, error: findError } = await supabase
        .from('dm_calls')
        .select('id')
        .eq('channel_id', channelId)
        .eq('caller_id', userId)
        .eq('status', 'ringing')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (findError || !call) {
        throw new HttpException(
          'No ringing call found to cancel',
          HttpStatus.NOT_FOUND,
        );
      }

      const { error: updateError } = await supabase
        .from('dm_calls')
        .update({ status: 'ended', ended_at: now })
        .eq('id', call.id);

      if (updateError) {
        throw new HttpException(
          'Failed to cancel call',
          HttpStatus.INTERNAL_SERVER_ERROR,
        );
      }

      // Remove caller's voice participant
      await supabase
        .from('voice_participants')
        .delete()
        .eq('channel_id', channelId)
        .eq('user_id', userId);
    } else if (action === 'end') {
      // Either party ends an active call
      const { data: call, error: findError } = await supabase
        .from('dm_calls')
        .select('id, caller_id, recipient_id')
        .eq('channel_id', channelId)
        .eq('status', 'active')
        .or(`caller_id.eq.${userId},recipient_id.eq.${userId}`)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (findError || !call) {
        throw new HttpException(
          'No active call found to end',
          HttpStatus.NOT_FOUND,
        );
      }

      const { error: updateError } = await supabase
        .from('dm_calls')
        .update({ status: 'ended', ended_at: now })
        .eq('id', call.id);

      if (updateError) {
        throw new HttpException(
          'Failed to end call',
          HttpStatus.INTERNAL_SERVER_ERROR,
        );
      }

      // Remove both participants
      await supabase
        .from('voice_participants')
        .delete()
        .eq('channel_id', channelId)
        .in('user_id', [call.caller_id, call.recipient_id]);
    }

    return { success: true };
  }

  // ── DM Call Timeout Cleanup ────────────────────────────────────────

  @Interval(10000) // Run every 10 seconds
  async cleanupMissedDmCalls() {
    try {
      const supabase = this.supabaseService.getServiceClient();
      const thirtySecondsAgo = new Date(
        Date.now() - 30 * 1000,
      ).toISOString();

      const { data: missedCalls, error } = await supabase
        .from('dm_calls')
        .update({
          status: 'missed',
          ended_at: new Date().toISOString(),
        })
        .eq('status', 'ringing')
        .lt('created_at', thirtySecondsAgo)
        .select('id, channel_id, caller_id');

      if (error) {
        this.logger.error('Failed to cleanup missed DM calls', error);
        return;
      }

      // Clean up voice_participants for missed calls
      if (missedCalls && missedCalls.length > 0) {
        for (const call of missedCalls) {
          await supabase
            .from('voice_participants')
            .delete()
            .eq('channel_id', call.channel_id)
            .eq('user_id', call.caller_id);
        }
        this.logger.log(
          `Marked ${missedCalls.length} DM call(s) as missed`,
        );
      }

      // Also clean up ghost active calls — active for over 2 minutes
      // with no voice_participants left (happens when webhook misses cleanup)
      const twoMinutesAgo = new Date(Date.now() - 2 * 60 * 1000).toISOString();
      const { data: activeCalls } = await supabase
        .from('dm_calls')
        .select('id, channel_id')
        .eq('status', 'active')
        .lt('created_at', twoMinutesAgo);

      if (activeCalls && activeCalls.length > 0) {
        for (const call of activeCalls) {
          const { data: participants } = await supabase
            .from('voice_participants')
            .select('user_id')
            .eq('channel_id', call.channel_id);

          if (!participants || participants.length === 0) {
            await supabase
              .from('dm_calls')
              .update({ status: 'ended', ended_at: new Date().toISOString() })
              .eq('id', call.id);
            this.logger.log(`Ended ghost active DM call ${call.id}`);
          }
        }
      }
    } catch (err) {
      this.logger.error('Error in DM call cleanup', err);
    }
  }
}
