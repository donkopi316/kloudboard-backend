import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

const DEFAULT_API_BASE_URL = 'https://api.dots.dev/api/v2';

/**
 * Shared HTTP transport for Dots API (app credentials vs org credentials).
 * Use from {@link DotsService}; other domain-specific logic stays in that service.
 */
@Injectable()
export class DotsHttpClient {
  private readonly baseUrl: string;
  private readonly authHeader: string;
  private readonly orgAuthHeader: string;

  constructor(private readonly configService: ConfigService) {
    const clientId = this.configService.get<string>('DOTS_CLIENT_ID') ?? '';
    const apiKey = this.configService.get<string>('DOTS_API_KEY') ?? '';
    this.baseUrl =
      this.configService.get<string>('DOTS_API_BASE_URL') ?? DEFAULT_API_BASE_URL;

    if (!clientId || !apiKey) {
      this.authHeader = '';
    } else {
      const credentials = Buffer.from(`${clientId}:${apiKey}`).toString('base64');
      this.authHeader = `Basic ${credentials}`;
    }

    const orgClientId = this.configService.get<string>('DOTS_ORG_CLIENT_ID') ?? '';
    const orgApiKey = this.configService.get<string>('DOTS_ORG_API_KEY') ?? '';
    if (!orgClientId || !orgApiKey) {
      this.orgAuthHeader = '';
    } else {
      const orgCredentials = Buffer.from(`${orgClientId}:${orgApiKey}`).toString('base64');
      this.orgAuthHeader = `Basic ${orgCredentials}`;
    }
  }

  getBaseUrl(): string {
    return this.baseUrl.replace(/\/$/, '');
  }

  getAppAuthHeader(): string {
    return this.authHeader;
  }

  getOrgAuthHeader(): string {
    return this.orgAuthHeader;
  }

  /**
   * Parse error body from a non-OK Dots response.
   */
  static async parseErrorBody(response: Response): Promise<string> {
    const text = await response.text();
    try {
      const json = JSON.parse(text) as { message?: string; error?: string };
      return json.message ?? json.error ?? JSON.stringify(json);
    } catch {
      return text || response.statusText;
    }
  }

  /**
   * GET with app (project) credentials.
   */
  async getApp(path: string): Promise<Response> {
    const url = `${this.getBaseUrl()}${path.startsWith('/') ? path : `/${path}`}`;
    return fetch(url, {
      method: 'GET',
      headers: {
        Authorization: this.authHeader,
        'Content-Type': 'application/json',
      },
    });
  }

  /**
   * POST JSON with app credentials.
   */
  async postAppJson(path: string, body: Record<string, unknown>): Promise<Response> {
    const url = `${this.getBaseUrl()}${path.startsWith('/') ? path : `/${path}`}`;
    return fetch(url, {
      method: 'POST',
      headers: {
        Authorization: this.authHeader,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  }
}
