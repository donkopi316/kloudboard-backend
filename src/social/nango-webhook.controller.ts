import {
  Controller,
  Post,
  Req,
  HttpException,
  HttpStatus,
  RawBodyRequest,
  Logger,
} from '@nestjs/common';
import { Request } from 'express';
import { ConfigService } from '@nestjs/config';
import { NangoService } from './nango.service';
import { SocialStatsService } from './social-stats.service';

/** Nango → Kloudboard auth webhooks (no user JWT; verify HMAC). */
@Controller('api/webhooks/nango')
export class NangoWebhookController {
  private readonly logger = new Logger(NangoWebhookController.name);

  constructor(
    private readonly config: ConfigService,
    private readonly nangoService: NangoService,
    private readonly statsService: SocialStatsService,
  ) {}

  @Post()
  async handle(@Req() req: RawBodyRequest<Request>) {
    const rawBody = req.rawBody;
    const bodyBuffer =
      rawBody instanceof Buffer
        ? rawBody
        : Buffer.from(typeof rawBody === 'string' ? rawBody : '');

    if (!bodyBuffer.length) {
      throw new HttpException('Missing request body', HttpStatus.BAD_REQUEST);
    }

    const hmacHeader = req.headers['x-nango-hmac-sha256'] as string | undefined;
    if (!this.nangoService.verifyWebhookSignature(bodyBuffer, hmacHeader)) {
      throw new HttpException('Invalid webhook signature', HttpStatus.UNAUTHORIZED);
    }

    let body: Record<string, unknown>;
    try {
      body = JSON.parse(bodyBuffer.toString('utf8')) as Record<string, unknown>;
    } catch {
      throw new HttpException('Invalid JSON body', HttpStatus.BAD_REQUEST);
    }

    const type = body.type;
    const operation = body.operation;
    if (type !== 'auth' || (operation !== 'creation' && operation !== 'override')) {
      return { ok: true, skipped: true };
    }

    if (body.success !== true) {
      return { ok: true, skipped: true };
    }

    const youtubeKey = this.nangoService.getYoutubeProviderConfigKey();
    const providerConfigKey =
      typeof body.providerConfigKey === 'string' ? body.providerConfigKey.trim() : '';
    if (!youtubeKey || providerConfigKey !== youtubeKey) {
      return { ok: true, skipped: true };
    }

    if (this.config.get<string>('YOUTUBE_USE_NANGO')?.trim() !== 'true') {
      this.logger.debug('[Nango webhook] YOUTUBE_USE_NANGO is not enabled; ack only');
      return { ok: true, ignored: true };
    }
    if (!this.nangoService.isYoutubeNangoConfigured()) {
      this.logger.warn('[Nango webhook] Nango not configured; ack only');
      return { ok: true, ignored: true };
    }

    const connectionId =
      typeof body.connectionId === 'string' ? body.connectionId.trim() : '';
    if (!connectionId) {
      return { ok: true, skipped: true };
    }

    const tags = (body.tags && typeof body.tags === 'object' ? body.tags : {}) as Record<
      string,
      string
    >;
    const userId = tags.end_user_id ?? tags['end_user_id'];
    if (!userId || typeof userId !== 'string') {
      this.logger.warn('[Nango webhook] Missing tags.end_user_id');
      return { ok: true, skipped: true };
    }

    const rawProject = tags.project_id ?? tags['project_id'];
    const projectId =
      !rawProject || rawProject === 'global' ? undefined : String(rawProject).trim() || undefined;

    try {
      await this.statsService.linkYouTubeNangoConnection(
        userId,
        projectId,
        connectionId,
        providerConfigKey,
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (e instanceof HttpException) {
        const status = e.getStatus();
        if (status === HttpStatus.FORBIDDEN || status === HttpStatus.BAD_REQUEST) {
          this.logger.warn(`[Nango webhook] Link skipped: ${msg}`);
          return { ok: true, skipped: true };
        }
      }
      this.logger.error(`[Nango webhook] link failed: ${msg}`);
      throw new HttpException(
        { error: 'link_failed', message: msg },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    return { ok: true };
  }
}
