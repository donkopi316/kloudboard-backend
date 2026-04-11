import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { google } from 'googleapis';
import { SupabaseService } from '../supabase/supabase.service';

export interface CreateTaskFromChatBody {
  title: string;
  description?: string;
  deadline?: string;
  assignedToUserId?: string;
  contextMessages?: Array<{ content: string; user_name?: string; created_at?: string }>;
  sourceMessageId?: string;
}

export interface CreateTaskFromChatResult {
  googleTaskId: string | null;
  googleError: string | null;
}

function buildNotes(body: CreateTaskFromChatBody, projectId: string): string {
  const lines: string[] = [];
  if (body.description?.trim()) {
    lines.push(body.description.trim());
  }
  if (body.contextMessages && body.contextMessages.length > 0) {
    lines.push('');
    lines.push('Context from chat:');
    const snippet = body.contextMessages.slice(-6);
    for (const msg of snippet) {
      const author = msg.user_name || 'Someone';
      const content =
        typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content);
      lines.push(`- ${author}: ${content}`);
    }
  }
  lines.push('');
  lines.push(`Source: kloudboard project ${projectId}`);
  if (body.sourceMessageId) {
    lines.push(`Chat message id: ${body.sourceMessageId}`);
  }
  return lines.join('\n').trim();
}

@Injectable()
export class GoogleTasksService {
  private readonly logger = new Logger(GoogleTasksService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly supabase: SupabaseService,
  ) {}

  /**
   * Create a Google Task for the current user from chat payload.
   * Uses users.google_refresh_token (same as Google Calendar connect).
   */
  async createTaskFromChat(
    userId: string,
    body: CreateTaskFromChatBody,
    projectId: string,
  ): Promise<CreateTaskFromChatResult> {
    let googleTaskId: string | null = null;
    let googleError: string | null = null;

    const supabase = this.supabase.getServiceClient();
    const { data: user, error } = await supabase
      .from('users')
      .select('google_refresh_token')
      .eq('id', userId)
      .maybeSingle();

    if (error || !user?.google_refresh_token) {
      googleError = 'Google Tasks is not connected for this user';
      return { googleTaskId, googleError };
    }

    const clientId = this.config.get<string>('GOOGLE_CLIENT_ID');
    const clientSecret = this.config.get<string>('GOOGLE_CLIENT_SECRET');
    const redirectUri = this.config.get<string>('GOOGLE_REDIRECT_URI');

    if (!clientId || !clientSecret || !redirectUri) {
      googleError = 'Google Tasks is not connected for this user';
      return { googleTaskId, googleError };
    }

    try {
      const oauth2Client = new google.auth.OAuth2(clientId, clientSecret, redirectUri);
      oauth2Client.setCredentials({
        refresh_token: user.google_refresh_token,
      });

      const tasksApi = google.tasks({ version: 'v1', auth: oauth2Client });
      const notes = buildNotes(body, projectId);

      const requestBody: Record<string, unknown> = {
        title: body.title,
        notes,
      };

      if (body.deadline) {
        requestBody.due = new Date(`${body.deadline}T23:59:00Z`).toISOString();
      }

      const res = await tasksApi.tasks.insert({
        tasklist: '@default',
        requestBody,
      });

      if (res.data?.id) {
        googleTaskId = res.data.id;
      }
    } catch (err: any) {
      this.logger.warn(
        `[createTaskFromChat] Failed to create Google Task for user ${userId}: ${err?.message ?? err}`,
      );
      const message: string =
        err?.response?.data?.error?.message ?? err?.message ?? '';

      if (err && (err.code === 403 || err.status === 403)) {
        if (
          message.includes('tasks.googleapis.com') ||
          message.includes('Google Tasks API has not been used in project')
        ) {
          googleError =
            'Google Tasks API is disabled for this Google Cloud project. Enable it in Google Cloud Console, then try again.';
        } else {
          googleError =
            'Google account is missing Google Tasks permission. Please disconnect and reconnect Google in Calendar settings.';
        }
      } else {
        googleError = 'Failed to create Google Task';
      }
    }

    return { googleTaskId, googleError };
  }
}
