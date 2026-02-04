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

    const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    if (!tokenRes.ok) {
      const errText = await tokenRes.text();
      this.logger.warn(`[getAccessTokenForUser] token refresh failed: ${tokenRes.status} ${errText}`);
      return null;
    }

    const data = (await tokenRes.json()) as { access_token?: string };
    return data.access_token ?? null;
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

    // Attendees: minimal shape so Google sends invitation emails
    const attendees = (params.attendees ?? [])
      .filter((a) => a.email?.trim())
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
}
