import {
  Controller,
  Post,
  Req,
  HttpException,
  HttpStatus,
  RawBodyRequest,
} from '@nestjs/common';
import { Request } from 'express';
import { ConfigService } from '@nestjs/config';
import { Webhook } from 'svix';
import { EconomyService } from './economy.service';
import { WalletService } from './wallet.service';
import { SupabaseService } from '../supabase/supabase.service';

/**
 * Webhook endpoint for Dots.dev payout link events (delivered via Svix).
 * Configure in Dots Dashboard → API Management → Manage Webhooks:
 * subscribe to the event that fires when a payout link is claimed,
 * and set the endpoint URL to: {BASE_URL}/api/webhooks/dots/payout-link-claimed
 *
 * Set DOTS_WEBHOOK_SECRET in env (from Dots/Svix dashboard) to verify signatures.
 * Payload can be: { "payout_link_id": "..." } or Svix-wrapped { "data": { "id": "..." } } or { "data": { "object": { "id": "..." } } }.
 */
@Controller('api/webhooks/dots')
export class EconomyDotsWebhookController {
  constructor(
    private readonly economyService: EconomyService,
    private readonly walletService: WalletService,
    private readonly configService: ConfigService,
    private readonly supabaseService: SupabaseService,
  ) {}

  @Post('payout-link-claimed')
  async payoutLinkClaimed(@Req() req: RawBodyRequest<Request>) {
    const rawBody = req.rawBody;
    const bodyStr =
      rawBody instanceof Buffer ? rawBody.toString('utf8') : typeof rawBody === 'string' ? rawBody : null;

    if (!bodyStr || bodyStr.length === 0) {
      throw new HttpException(
        'Missing request body',
        HttpStatus.BAD_REQUEST,
      );
    }

    const webhookSecret = this.configService.get<string>('DOTS_WEBHOOK_SECRET')?.trim();
    let body: Record<string, unknown>;

    if (webhookSecret) {
      const headers: Record<string, string> = {
        'svix-id': req.headers['svix-id'] as string,
        'svix-timestamp': req.headers['svix-timestamp'] as string,
        'svix-signature': req.headers['svix-signature'] as string,
      };
      if (!headers['svix-id'] || !headers['svix-timestamp'] || !headers['svix-signature']) {
        throw new HttpException(
          'Missing Svix headers (svix-id, svix-timestamp, svix-signature)',
          HttpStatus.UNAUTHORIZED,
        );
      }
      try {
        const wh = new Webhook(webhookSecret);
        body = wh.verify(bodyStr, headers) as Record<string, unknown>;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Invalid webhook signature';
        throw new HttpException(message, HttpStatus.UNAUTHORIZED);
      }
    } else {
      try {
        body = JSON.parse(bodyStr) as Record<string, unknown>;
      } catch {
        throw new HttpException(
          'Invalid JSON body',
          HttpStatus.BAD_REQUEST,
        );
      }
    }

    const payoutLinkId = this.extractPayoutLinkId(body);
    if (!payoutLinkId) {
      // Log structure (no PII) to debug Dots payload shape
      const structure = this.describeStructure(body);
      console.warn('[Dots webhook] Could not extract payout_link_id. Body structure:', structure);
      throw new HttpException(
        'Missing payout_link_id (expected in body.payout_link_id, body.data.id, or body.data.object.id)',
        HttpStatus.BAD_REQUEST,
      );
    }

    try {
      const result = await this.economyService.markPayoutLinesAsPaidByDotsLinkId(
        payoutLinkId,
      );
      return { ok: true, updated: result.updated };
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to mark payouts as paid';
      const status =
        error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message, status);
    }
  }

  /**
   * Webhook for Dots flow completion (e.g. onboard + compliance + manage-payouts).
   * Configure in Dots Dashboard to point to: {BASE_URL}/api/webhooks/dots/flow-completed
   * Payload should include metadata.kloud_user_id (our user id) so we can set bank_details_completed_at.
   */
  @Post('flow-completed')
  async flowCompleted(@Req() req: RawBodyRequest<Request>) {
    const rawBody = req.rawBody;
    const bodyStr =
      rawBody instanceof Buffer ? rawBody.toString('utf8') : typeof rawBody === 'string' ? rawBody : null;

    if (!bodyStr || bodyStr.length === 0) {
      throw new HttpException('Missing request body', HttpStatus.BAD_REQUEST);
    }

    const webhookSecret = this.configService.get<string>('DOTS_WEBHOOK_SECRET')?.trim();
    let body: Record<string, unknown>;

    if (webhookSecret) {
      const headers: Record<string, string> = {
        'svix-id': req.headers['svix-id'] as string,
        'svix-timestamp': req.headers['svix-timestamp'] as string,
        'svix-signature': req.headers['svix-signature'] as string,
      };
      if (!headers['svix-id'] || !headers['svix-timestamp'] || !headers['svix-signature']) {
        throw new HttpException(
          'Missing Svix headers (svix-id, svix-timestamp, svix-signature)',
          HttpStatus.UNAUTHORIZED,
        );
      }
      try {
        const wh = new Webhook(webhookSecret);
        body = wh.verify(bodyStr, headers) as Record<string, unknown>;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Invalid webhook signature';
        throw new HttpException(message, HttpStatus.UNAUTHORIZED);
      }
    } else {
      try {
        body = JSON.parse(bodyStr) as Record<string, unknown>;
      } catch {
        throw new HttpException('Invalid JSON body', HttpStatus.BAD_REQUEST);
      }
    }

    const kloudUserId = this.extractKloudUserId(body);
    if (!kloudUserId) {
      const structure = this.describeStructure(body);
      console.warn('[Dots webhook flow-completed] Could not extract kloud_user_id. Body structure:', structure);
      throw new HttpException(
        'Missing metadata.kloud_user_id (our user id) in webhook payload',
        HttpStatus.BAD_REQUEST,
      );
    }

    const dotsUserId = this.extractDotsUserId(body);
    const supabase = this.supabaseService.getServiceClient();
    const { error } = await supabase
      .from('users')
      .update({
        bank_details_completed_at: new Date().toISOString(),
        ...(dotsUserId ? { dots_user_id: dotsUserId } : {}),
      })
      .eq('id', kloudUserId);

    if (error) {
      console.error('[Dots webhook flow-completed] Update users error:', error);
      throw new HttpException('Failed to update user', HttpStatus.INTERNAL_SERVER_ERROR);
    }
    return { ok: true };
  }

  /**
   * Webhook for Dots transfer status updates (e.g. transfer.completed, transfer.failed).
   * Configure in Dots Dashboard → Manage Webhooks: add endpoint {BASE_URL}/api/webhooks/dots/transfer-status
   * and subscribe to transfer events. Set DOTS_WEBHOOK_SECRET to verify signatures.
   * Payload typically has transfer id and status in body.data.object.id and body.data.object.status (or similar).
   */
  @Post('transfer-status')
  async transferStatus(@Req() req: RawBodyRequest<Request>) {
    const rawBody = req.rawBody;
    const bodyStr =
      rawBody instanceof Buffer ? rawBody.toString('utf8') : typeof rawBody === 'string' ? rawBody : null;

    if (!bodyStr || bodyStr.length === 0) {
      throw new HttpException('Missing request body', HttpStatus.BAD_REQUEST);
    }

    const webhookSecret = this.configService.get<string>('DOTS_WEBHOOK_SECRET')?.trim();
    let body: Record<string, unknown>;

    if (webhookSecret) {
      const headers: Record<string, string> = {
        'svix-id': req.headers['svix-id'] as string,
        'svix-timestamp': req.headers['svix-timestamp'] as string,
        'svix-signature': req.headers['svix-signature'] as string,
      };
      if (!headers['svix-id'] || !headers['svix-timestamp'] || !headers['svix-signature']) {
        throw new HttpException(
          'Missing Svix headers (svix-id, svix-timestamp, svix-signature)',
          HttpStatus.UNAUTHORIZED,
        );
      }
      try {
        const wh = new Webhook(webhookSecret);
        body = wh.verify(bodyStr, headers) as Record<string, unknown>;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Invalid webhook signature';
        throw new HttpException(message, HttpStatus.UNAUTHORIZED);
      }
    } else {
      try {
        body = JSON.parse(bodyStr) as Record<string, unknown>;
      } catch {
        throw new HttpException('Invalid JSON body', HttpStatus.BAD_REQUEST);
      }
    }

    const { transferId, status } = this.extractTransferIdAndStatus(body);
    if (!transferId || !status) {
      const structure = this.describeStructure(body);
      console.warn('[Dots webhook transfer-status] Could not extract transfer id/status. Body structure:', structure);
      throw new HttpException(
        'Missing transfer id or status (expected in body.data.object.id and body.data.object.status, or body.transfer_id and body.status)',
        HttpStatus.BAD_REQUEST,
      );
    }

    try {
      const result = await this.walletService.updateTransferStatusByDotsTransferId(transferId, status);
      return { ok: true, depositUpdated: result.depositUpdated, withdrawalUpdated: result.withdrawalUpdated };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to update transfer status';
      const statusCode =
        error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message, statusCode);
    }
  }

  private extractTransferIdAndStatus(body: Record<string, unknown>): { transferId: string | null; status: string | null } {
    const tryStr = (v: unknown): string | null =>
      typeof v === 'string' && v.trim() ? v.trim() : null;

    const data = body?.data as Record<string, unknown> | undefined;
    const obj = data?.object as Record<string, unknown> | undefined;
    const transferId =
      tryStr(body?.transfer_id) ??
      tryStr(body?.id) ??
      tryStr(data?.transfer_id) ??
      tryStr(data?.id) ??
      (obj ? tryStr(obj.transfer_id) ?? tryStr(obj.id) : null);
    const status =
      tryStr(body?.status) ??
      tryStr(data?.status) ??
      (obj ? tryStr(obj.status) : null);
    return { transferId, status };
  }

  private extractKloudUserId(body: Record<string, unknown>): string | null {
    const fromMeta = (m: unknown): string | null => {
      if (m && typeof m === 'object' && typeof (m as Record<string, unknown>).kloud_user_id === 'string') {
        const id = (m as Record<string, unknown>).kloud_user_id as string;
        return id.trim() || null;
      }
      return null;
    };
    const data = body?.data as Record<string, unknown> | undefined;
    const obj = data?.object as Record<string, unknown> | undefined;
    return fromMeta(body?.metadata) ?? fromMeta(data?.metadata) ?? fromMeta(obj?.metadata) ?? null;
  }

  private extractDotsUserId(body: Record<string, unknown>): string | null {
    const data = body?.data as Record<string, unknown> | undefined;
    const obj = data?.object as Record<string, unknown> | undefined;
    const id = body?.user_id ?? data?.user_id ?? obj?.user_id;
    return typeof id === 'string' && id.trim() ? id.trim() : null;
  }

  /** UUID-like pattern for payout link ids from Dots (e.g. 84599a5f-83e6-49fe-9eb7-c4fbe0afc266) */
  private static readonly UUID_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  /**
   * Extract Dots payout link id from various payload shapes (Svix/Dots wrappers).
   * Tries known paths first, then scans for any UUID in id/payout_link_id fields.
   */
  private extractPayoutLinkId(body: Record<string, unknown>): string | null {
    const tryId = (v: unknown): string | null => {
      if (typeof v !== 'string' || !v.trim()) return null;
      const s = v.trim();
      return EconomyDotsWebhookController.UUID_REGEX.test(s) ? s : null;
    };

    // Direct
    const direct = tryId(body?.payout_link_id) ?? tryId(body?.id);
    if (direct) return direct;

    const data = body?.data as Record<string, unknown> | undefined;
    if (data) {
      const fromData =
        tryId(data.id) ??
        tryId(data.payout_link_id) ??
        tryId((data.object as Record<string, unknown> | undefined)?.id) ??
        tryId((data.object as Record<string, unknown> | undefined)?.payout_link_id) ??
        tryId((data.data as Record<string, unknown> | undefined)?.id) ??
        tryId((data.payload as Record<string, unknown> | undefined)?.id);
      if (fromData) return fromData;
    }

    // event.data (alternative wrapper)
    const event = body?.event as Record<string, unknown> | undefined;
    if (event?.data) {
      const fromEvent = tryId((event.data as Record<string, unknown>).id)
        ?? tryId((event.data as Record<string, unknown>).payout_link_id);
      if (fromEvent) return fromEvent;
    }

    // payload (alternative wrapper)
    const payload = body?.payload as Record<string, unknown> | undefined;
    if (payload) {
      const fromPayload = tryId(payload.id) ?? tryId(payload.payout_link_id);
      if (fromPayload) return fromPayload;
    }

    // Fallback: deep scan for id or payout_link_id with UUID value
    const found = this.findUuidInObject(body);
    return found ?? null;
  }

  private findUuidInObject(obj: Record<string, unknown>, depth = 0): string | null {
    if (depth > 5) return null;
    for (const key of ['id', 'payout_link_id']) {
      const v = obj[key];
      if (typeof v === 'string' && v.trim() && EconomyDotsWebhookController.UUID_REGEX.test(v.trim()))
        return v.trim();
    }
    for (const v of Object.values(obj)) {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        const nested = this.findUuidInObject(v as Record<string, unknown>, depth + 1);
        if (nested) return nested;
      }
    }
    return null;
  }

  /** One-level description of body keys for debug logging (no PII). */
  private describeStructure(obj: unknown): string {
    if (obj === null || typeof obj !== 'object') return String(obj);
    if (Array.isArray(obj)) return `[array ${obj.length}]`;
    const keys = Object.keys(obj as Record<string, unknown>).sort();
    const parts = keys.map((k) => {
      const v = (obj as Record<string, unknown>)[k];
      if (v !== null && typeof v === 'object' && !Array.isArray(v))
        return `${k}:{${Object.keys(v).join(',')}}`;
      return `${k}:${typeof v}`;
    });
    return `{${parts.join(', ')}}`;
  }
}
