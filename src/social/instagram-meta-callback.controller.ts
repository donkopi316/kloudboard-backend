import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Post,
  Query,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IsNotEmpty, IsString } from 'class-validator';
import { SocialStatsService } from './social-stats.service';
import {
  createDataDeletionConfirmationCode,
  parseSignedRequest,
  verifyDataDeletionConfirmationCode,
} from './meta-signed-request.util';

class MetaSignedRequestBodyDto {
  @IsString()
  @IsNotEmpty()
  signed_request!: string;
}

@Controller('auth/instagram')
export class InstagramMetaCallbackController {
  constructor(
    private readonly config: ConfigService,
    private readonly statsService: SocialStatsService,
  ) {}

  private getAppSecret(): string {
    const s = this.config.get<string>('INSTAGRAM_CLIENT_SECRET')?.trim();
    if (!s) {
      throw new HttpException(
        { error: 'not_configured' },
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    return s;
  }

  private getBackendBaseUrl(): string {
    return (
      this.config.get<string>('BACKEND_URL') ||
      this.config.get<string>('NEXT_PUBLIC_BACKEND_URL') ||
      'http://localhost:5000'
    )
      .replace(/\/$/, '')
      .replace(/\/api\/?$/, '');
  }

  @Post('deauthorize')
  @HttpCode(200)
  async deauthorize(@Body() body: MetaSignedRequestBodyDto): Promise<void> {
    const secret = this.getAppSecret();
    const data = parseSignedRequest(body.signed_request, secret);
    if (!data) {
      throw new BadRequestException('invalid signed_request');
    }
    const fbUserId =
      data.user_id != null && String(data.user_id) !== ''
        ? String(data.user_id)
        : '';
    if (!fbUserId) {
      throw new BadRequestException('invalid payload');
    }
    await this.statsService.deleteInstagramConnectionsByMetaFacebookUserId(fbUserId);
  }

  @Post('delete')
  @HttpCode(200)
  async dataDeletion(
    @Body() body: MetaSignedRequestBodyDto,
  ): Promise<{ url: string; confirmation_code: string }> {
    const secret = this.getAppSecret();
    const data = parseSignedRequest(body.signed_request, secret);
    if (!data) {
      throw new BadRequestException('invalid signed_request');
    }
    const fbUserId =
      data.user_id != null && String(data.user_id) !== ''
        ? String(data.user_id)
        : '';
    if (!fbUserId) {
      throw new BadRequestException('invalid payload');
    }
    await this.statsService.deleteInstagramConnectionsByMetaFacebookUserId(fbUserId);
    const confirmationCode = createDataDeletionConfirmationCode(fbUserId, secret);
    const base = this.getBackendBaseUrl();
    const url = `${base}/auth/instagram/data-deletion-status?confirmation_code=${encodeURIComponent(
      confirmationCode,
    )}`;
    return { url, confirmation_code: confirmationCode };
  }

  @Get('data-deletion-status')
  dataDeletionStatus(
    @Query('confirmation_code') code: string | undefined,
  ): { status: string } {
    if (!code?.trim()) {
      throw new BadRequestException('missing confirmation_code');
    }
    const secret = this.getAppSecret();
    const v = verifyDataDeletionConfirmationCode(code, secret);
    if (!v) {
      throw new BadRequestException('invalid confirmation_code');
    }
    return { status: 'completed' };
  }
}
