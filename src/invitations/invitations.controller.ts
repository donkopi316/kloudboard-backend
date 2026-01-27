import {
  Controller,
  Get,
  Post,
  UseGuards,
  Request,
  Param,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { InvitationsService } from './invitations.service';

@Controller('api/invitations')
@UseGuards(SupabaseAuthGuard)
export class InvitationsController {
  constructor(private invitationsService: InvitationsService) { }

  @Get()
  async getPendingInvitations(@Request() req: any) {
    try {
      return await this.invitationsService.getPendingInvitations(
        req.user.userId,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      throw new HttpException(
        message || 'Failed to fetch invitations',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post(':invitationToken/accept')
  async acceptInvitation(
    @Param('invitationToken') invitationToken: string,
    @Request() req: any,
  ) {
    try {
      return await this.invitationsService.acceptInvitation(
        invitationToken,
        req.user.userId,
      );
    } catch (error) {
      console.error('[InvitationsController] Error accepting invitation:', error);
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      if (message.includes('expired') || message.includes('already been')) {
        throw new HttpException(message, HttpStatus.BAD_REQUEST);
      }
      throw new HttpException(
        message || 'Failed to accept invitation',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post(':invitationToken/decline')
  async declineInvitation(
    @Param('invitationToken') invitationToken: string,
    @Request() req: any,
  ) {
    try {
      return await this.invitationsService.declineInvitation(
        invitationToken,
        req.user.userId,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      if (message.includes('already been')) {
        throw new HttpException(message, HttpStatus.BAD_REQUEST);
      }
      throw new HttpException(
        message || 'Failed to decline invitation',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }
}
