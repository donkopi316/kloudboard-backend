import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { google } from 'googleapis';
import { SupabaseService } from '../supabase/supabase.service';

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';

export interface CreateCalendarEventParams {
  title: string;
  description?: string;
  startTime: string; // ISO
  endTime: string;   // ISO
  attendees?: Array<{ email: string; name?: string }>;
  /** Organizer's email; guests matching this are excluded so only external attendees get invite emails. */
  organizerEmail?: string;
}

export interface CreateCalendarEventResult {
  eventId: string;
  meetLink: string | null;
  htmlLink: string | null;
}

@Injectable()
export class GoogleCalendarService {
  private readonly logger = new Logger(GoogleCalendarService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly supabase: SupabaseService,
  ) { }

  /**
   * Get a valid Google access token for the user, using their stored refresh token.
   */
  async getAccessTokenForUser(userId: string): Promise<string | null> {
    const supabase = this.supabase.getServiceClient();
    const { data: user, error } = await supabase
      .from('users')
      .select('google_refresh_token')
      .eq('id', userId)
      .maybeSingle();

    if (error || !user?.google_refresh_token) {
      this.logger.debug(`[getAccessTokenForUser] no token for user ${userId}: ${error?.message ?? 'no refresh_token'}`);
      return null;
    }

    const clientId = this.config.get<string>('GOOGLE_CLIENT_ID');
    const clientSecret = this.config.get<string>('GOOGLE_CLIENT_SECRET');
    if (!clientId || !clientSecret) {
      this.logger.warn('[getAccessTokenForUser] GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET not set');
      return null;
    }

    const body = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: user.google_refresh_token,
      grant_type: 'refresh_token',
    });

    try {
      const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      });

      if (!tokenRes.ok) {
        const errText = await tokenRes.text();
        this.logger.warn(
          `[getAccessTokenForUser] token refresh failed for user ${userId}: ${tokenRes.status} ${errText}`,
        );
        // If Google says the token is invalid/expired, clear it so the UI stops showing "Google Calendar Connected".
        if (errText.includes('invalid_grant')) {
          await supabase
            .from('users')
            .update({ google_refresh_token: null })
            .eq('id', userId);
          this.logger.log(`[getAccessTokenForUser] Cleared invalid refresh token for user ${userId}`);
        }
        return null;
      }

      const data = (await tokenRes.json()) as { access_token?: string };
      return data.access_token ?? null;
    } catch (err) {
      this.logger.warn(
        `[getAccessTokenForUser] fetch to Google token endpoint failed: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      return null;
    }
  }

  /**
   * Create a calendar event (and optional Google Meet) in the user's primary Google Calendar.
   * Uses the official Google API client so sendUpdates is applied and invitations are sent.
   */
  async createEvent(
    userId: string,
    params: CreateCalendarEventParams,
  ): Promise<CreateCalendarEventResult | null> {
    const accessToken = await this.getAccessTokenForUser(userId);
    if (!accessToken) {
      this.logger.warn(`[createEvent] No Google access token for user ${userId} – calendar event not created, no invitations sent`);
      return null;
    }

    // Attendees: minimal shape so Google sends invitation emails. Exclude organizer so only
    // external guests receive invite emails (Google does not email the calendar owner when they're listed as attendee).
    const organizerLower = params.organizerEmail?.trim().toLowerCase() ?? '';
    const attendees = (params.attendees ?? [])
      .filter((a) => a.email?.trim())
      .filter((a) => !organizerLower || a.email.trim().toLowerCase() !== organizerLower)
      .map((a) => ({
        email: a.email.trim(),
        ...(a.name?.trim() ? { displayName: a.name.trim() } : {}),
      }));

    this.logger.log(
      `[createEvent] Creating event with sendUpdates=all, attendees (${attendees.length}): ${attendees.length ? attendees.map((a) => a.email).join(', ') : 'none'}`,
    );

    const requestId = `meet-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const auth = new google.auth.OAuth2();
    auth.setCredentials({ access_token: accessToken });
    const calendar = google.calendar({ version: 'v3', auth });

    const requestBody: Record<string, unknown> = {
      summary: params.title,
      description: params.description ?? undefined,
      start: { dateTime: params.startTime, timeZone: 'UTC' },
      end: { dateTime: params.endTime, timeZone: 'UTC' },
      ...(attendees.length > 0 ? { attendees } : {}),
      conferenceData: {
        createRequest: {
          requestId,
          conferenceSolutionKey: { type: 'hangoutsMeet' },
        },
      },
      reminders: {
        useDefault: false,
        overrides: [
          { method: 'email', minutes: 24 * 60 },
          { method: 'popup', minutes: 30 },
        ],
      },
    };

    const res = await calendar.events.insert({
      calendarId: 'primary',
      sendUpdates: 'all',
      conferenceDataVersion: 1,
      requestBody,
    });

    const event = res.data;
    return {
      eventId: event.id ?? '',
      meetLink: event.hangoutLink ?? event.conferenceData?.entryPoints?.find((e) => e.entryPointType === 'video')?.uri ?? null,
      htmlLink: event.htmlLink ?? null,
    };
  }

  /**
   * Get a calendar event by ID. Returns null if the event does not exist or is cancelled (deleted in Google).
   */
  async getEventOrNull(userId: string, eventId: string): Promise<{ status: string } | null> {
    const accessToken = await this.getAccessTokenForUser(userId);
    if (!accessToken) return null;

    const auth = new google.auth.OAuth2();
    auth.setCredentials({ access_token: accessToken });
    const calendar = google.calendar({ version: 'v3', auth });

    try {
      const res = await calendar.events.get({
        calendarId: 'primary',
        eventId,
      });
      const event = res.data;
      if (!event.id) return null;
      if (event.status === 'cancelled') return null;
      return { status: event.status ?? 'confirmed' };
    } catch (err: unknown) {
      const code = err && typeof err === 'object' && 'code' in err ? (err as { code?: number }).code : undefined;
      const status = err && typeof err === 'object' && 'response' in err && (err as { response?: { status?: number } }).response ? (err as { response: { status?: number } }).response.status : undefined;
      if (code === 404 || code === 410 || status === 404 || status === 410) return null;
      this.logger.warn(`[getEventOrNull] eventId=${eventId} error: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  }

  /**
   * List calendar events in a time range (for legacy sync: match meetings without google_event_id).
   */
  async listEvents(
    userId: string,
    timeMin: string,
    timeMax: string,
  ): Promise<Array<{ id: string; summary: string | null; start: string | null }>> {
    const accessToken = await this.getAccessTokenForUser(userId);
    if (!accessToken) return [];

    const auth = new google.auth.OAuth2();
    auth.setCredentials({ access_token: accessToken });
    const calendar = google.calendar({ version: 'v3', auth });

    try {
      const res = await calendar.events.list({
        calendarId: 'primary',
        timeMin,
        timeMax,
        singleEvents: true,
        orderBy: 'startTime',
      });
      const items = res.data.items ?? [];
      return items
        .filter((e) => e.status !== 'cancelled')
        .map((e) => ({
          id: e.id ?? '',
          summary: e.summary ?? null,
          start: e.start?.dateTime ?? e.start?.date ?? null,
        }));
    } catch (err) {
      this.logger.warn(`[listEvents] error: ${err instanceof Error ? err.message : String(err)}`);
      return [];
    }
  }

  /**
   * Delete a calendar event in the user's primary calendar (e.g. when meeting is deleted in Kloudboard).
   */
  async deleteEvent(userId: string, eventId: string): Promise<boolean> {
    const accessToken = await this.getAccessTokenForUser(userId);
    if (!accessToken) return false;

    const auth = new google.auth.OAuth2();
    auth.setCredentials({ access_token: accessToken });
    const calendar = google.calendar({ version: 'v3', auth });

    try {
      await calendar.events.delete({
        calendarId: 'primary',
        eventId,
        sendUpdates: 'all',
      });
      return true;
    } catch (err) {
      this.logger.warn(`[deleteEvent] eventId=${eventId} error: ${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
  }
}
