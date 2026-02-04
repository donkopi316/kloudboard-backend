import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SupabaseService } from '../supabase/supabase.service';

const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const CALENDAR_EVENTS_URL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';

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
   */
  async createEvent(
    userId: string,
    params: CreateCalendarEventParams,
  ): Promise<CreateCalendarEventResult | null> {
    const accessToken = await this.getAccessTokenForUser(userId);
    if (!accessToken) {
      return null;
    }

    const attendees = (params.attendees ?? []).map((a) => ({
      email: a.email,
      displayName: a.name ?? undefined,
      responseStatus: 'needsAction' as const,
    }));

    const requestId = `meet-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const body = {
      summary: params.title,
      description: params.description ?? undefined,
      start: {
        dateTime: params.startTime,
        timeZone: 'UTC',
      },
      end: {
        dateTime: params.endTime,
        timeZone: 'UTC',
      },
      attendees: attendees.length > 0 ? attendees : undefined,
      conferenceData: {
        createRequest: {
          requestId,
          conferenceSolutionKey: {
            type: 'hangoutsMeet',
          },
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

    const url = `${CALENDAR_EVENTS_URL}?conferenceDataVersion=1&sendUpdates=all`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const errText = await res.text();
      this.logger.warn(`[createEvent] Calendar API error: ${res.status} ${errText}`);
      throw new Error(`Google Calendar failed: ${res.status}`);
    }

    const event = (await res.json()) as {
      id?: string;
      hangoutLink?: string;
      htmlLink?: string;
    };

    return {
      eventId: event.id ?? '',
      meetLink: event.hangoutLink ?? null,
      htmlLink: event.htmlLink ?? null,
    };
  }
}
