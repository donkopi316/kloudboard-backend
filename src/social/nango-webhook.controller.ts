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
  ) { }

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
    const twitterKey = this.nangoService.getTwitterProviderConfigKey();
    const tiktokKey = this.nangoService.getTikTokProviderConfigKey();
    const instagramKey = this.nangoService.getInstagramProviderConfigKey();
    const providerConfigKey =
      typeof body.providerConfigKey === 'string' ? body.providerConfigKey.trim() : '';

    const isYoutube = !!youtubeKey && providerConfigKey === youtubeKey;
    const isTwitter = !!twitterKey && providerConfigKey === twitterKey;
    const isTiktok = !!tiktokKey && providerConfigKey === tiktokKey;
    const isInstagram = !!instagramKey && providerConfigKey === instagramKey;
    if (!isYoutube && !isTwitter && !isTiktok && !isInstagram) {
      return { ok: true, skipped: true };
    }

    if (isYoutube) {
      if (this.config.get<string>('YOUTUBE_USE_NANGO')?.trim() !== 'true') {
        this.logger.debug('[Nango webhook] YOUTUBE_USE_NANGO is not enabled; ack only');
        return { ok: true, ignored: true };
      }
      if (!this.nangoService.isYoutubeNangoConfigured()) {
        this.logger.warn('[Nango webhook] YouTube Nango not configured; ack only');
        return { ok: true, ignored: true };
      }
    } else if (isTwitter) {
      if (this.config.get<string>('TWITTER_USE_NANGO')?.trim() !== 'true') {
        this.logger.debug('[Nango webhook] TWITTER_USE_NANGO is not enabled; ack only');
        return { ok: true, ignored: true };
      }
      if (!this.nangoService.isTwitterNangoConfigured()) {
        this.logger.warn('[Nango webhook] Twitter Nango not configured; ack only');
        return { ok: true, ignored: true };
      }
    } else if (isTiktok) {
      if (this.config.get<string>('TIKTOK_USE_NANGO')?.trim() !== 'true') {
        this.logger.debug('[Nango webhook] TIKTOK_USE_NANGO is not enabled; ack only');
        return { ok: true, ignored: true };
      }
      if (!this.nangoService.isTikTokNangoConfigured()) {
        this.logger.warn('[Nango webhook] TikTok Nango not configured; ack only');
        return { ok: true, ignored: true };
      }
    } else {
      if (this.config.get<string>('INSTAGRAM_USE_NANGO')?.trim() !== 'true') {
        this.logger.debug('[Nango webhook] INSTAGRAM_USE_NANGO is not enabled; ack only');
        return { ok: true, ignored: true };
      }
      if (!this.nangoService.isInstagramNangoConfigured()) {
        this.logger.warn('[Nango webhook] Instagram Nango not configured; ack only');
        return { ok: true, ignored: true };
      }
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
      if (isYoutube) {
        await this.statsService.linkYouTubeNangoConnection(
          userId,
          projectId,
          connectionId,
          providerConfigKey,
        );
      } else if (isTwitter) {
        await this.statsService.linkTwitterNangoConnection(
          userId,
          projectId,
          connectionId,
          providerConfigKey,
        );
      } else if (isTiktok) {
        await this.statsService.linkTikTokNangoConnection(
          userId,
          projectId,
          connectionId,
          providerConfigKey,
        );
      } else {
        await this.statsService.linkInstagramNangoConnection(
          userId,
          projectId,
          connectionId,
          providerConfigKey,
        );
      }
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
