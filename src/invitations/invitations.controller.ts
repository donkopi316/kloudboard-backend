import {
  Controller,
  Get,
  Post,
  Body,
  UseGuards,
  Request,
  Param,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { InvitationsService } from './invitations.service';

@Controller('api/invitations')
@UseGuards(AuthGuard('jwt'))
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

  @Post(':invitationId/accept')
  async acceptInvitation(
    @Param('invitationId') invitationId: string,
    @Request() req: any,
  ) {
    try {
      return await this.invitationsService.acceptInvitation(
        invitationId,
        req.user.userId,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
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

  @Post(':invitationId/decline')
  async declineInvitation(
    @Param('invitationId') invitationId: string,
    @Request() req: any,
  ) {
    try {
      return await this.invitationsService.declineInvitation(
        invitationId,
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
