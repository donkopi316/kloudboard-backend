import {
  Controller,
  Get,
  Param,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { InvitationsService } from './invitations.service';

/**
 * Public invitation routes (no auth). Used by the invite page to show project name and role before login.
 */
@Controller('api/invitations')
export class InvitationsPublicController {
  constructor(private invitationsService: InvitationsService) {}

  @Get('by-token/:token')
  async getInvitationByToken(@Param('token') token: string) {
    try {
      return await this.invitationsService.getInvitationByToken(token);
    } catch (error: any) {
      const message = error?.message ?? 'Failed to load invitation';
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      if (message.includes('expired')) {
        throw new HttpException(message, HttpStatus.BAD_REQUEST);
      }
      throw new HttpException(message, HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }
}
