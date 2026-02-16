import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { Agent } from 'undici';
import type { Dispatcher } from 'undici-types';

const CONNECT_TIMEOUT_MS = 60000;
const REQUEST_TIMEOUT_MS = 90000;

const supabaseAgent = new Agent({
  connect: {
    timeout: CONNECT_TIMEOUT_MS,
  },
  headersTimeout: REQUEST_TIMEOUT_MS,
  bodyTimeout: REQUEST_TIMEOUT_MS,
}) as unknown as Dispatcher;

function isTransientDnsError(error: any): boolean {
  const code = error?.cause?.code ?? error?.code;
  const syscall = error?.cause?.syscall ?? error?.syscall;
  const msg = (error?.message ?? error?.cause?.message ?? '').toString();
  return (
    code === 'EAI_AGAIN' ||
    code === 'ENOTFOUND' ||
    syscall === 'getaddrinfo' ||
    msg.includes('EAI_AGAIN') ||
    msg.includes('getaddrinfo')
  );
}

const DNS_RETRY_DELAY_MS = 2000;
const DNS_RETRY_ATTEMPTS = 2;

async function fetchWithTimeout(input: string | URL | Request, init?: RequestInit, attempt = 1): Promise<Response> {
  const controller = new AbortController();

  const timeout = setTimeout(() => {
    controller.abort();
  }, REQUEST_TIMEOUT_MS);

  try {
    const existingSignal = init?.signal;
    let finalSignal = controller.signal;

    if (existingSignal) {
      const merged = new AbortController();
      existingSignal.addEventListener('abort', () => merged.abort());
      controller.signal.addEventListener('abort', () => merged.abort());
      finalSignal = merged.signal;
    }

    const fetchInit: RequestInit = {
      ...init,
      signal: finalSignal,
      dispatcher: supabaseAgent,
    };

    const response = await fetch(input, fetchInit);

    clearTimeout(timeout);
    return response;
  } catch (error: any) {
    clearTimeout(timeout);

    if (error.name === 'AbortError' || error.code === 'UND_ERR_CONNECT_TIMEOUT' || error.cause?.code === 'UND_ERR_CONNECT_TIMEOUT') {
      const timeoutError = new Error(`Request timeout after ${REQUEST_TIMEOUT_MS / 1000} seconds`);
      (timeoutError as any).code = 'TIMEOUT';
      (timeoutError as any).cause = error.cause || error;
      throw timeoutError;
    }

    if (isTransientDnsError(error) && attempt < DNS_RETRY_ATTEMPTS) {
      await new Promise((r) => setTimeout(r, DNS_RETRY_DELAY_MS));
      return fetchWithTimeout(input, init, attempt + 1);
    }

    if (error.cause?.code === 'EAI_AGAIN' || error.cause?.code === 'ENOTFOUND' || error.cause?.syscall === 'getaddrinfo') {
      (error as any).cause = error.cause;
    }

    throw error;
  }
}

@Injectable()
export class SupabaseService {
  private supabase: SupabaseClient;
  private serviceClient: SupabaseClient | null = null;

  constructor(private configService: ConfigService) {
    const supabaseUrl = this.configService.get<string>(
      'NEXT_PUBLIC_SUPABASE_URL',
    );
    const supabaseKey = this.configService.get<string>(
      'NEXT_PUBLIC_SUPABASE_ANON_KEY',
    );
    const serviceRoleKey = this.configService.get<string>(
      'SUPABASE_SERVICE_ROLE_KEY',
    );

    if (!supabaseUrl || !supabaseKey) {
      throw new Error('Supabase URL and Key are required');
    }

    this.supabase = createClient(supabaseUrl, supabaseKey, {
      global: {
        fetch: fetchWithTimeout,
      },
      auth: {
        autoRefreshToken: true,
        persistSession: false,
        detectSessionInUrl: false,
      },
    });

    if (serviceRoleKey) {
      this.serviceClient = createClient(supabaseUrl, serviceRoleKey, {
        global: {
          fetch: fetchWithTimeout,
        },
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      });
    }
  }

  getClient(): SupabaseClient {
    return this.supabase;
  }

  getServiceClient(): SupabaseClient {
    if (!this.serviceClient) {
      throw new Error(
        'Service role client is not available. Check SUPABASE_SERVICE_ROLE_KEY configuration.',
      );
    }
    return this.serviceClient;
  }

  getClientWithRLS(bypassRLS: boolean = false): SupabaseClient {
    return bypassRLS ? this.getServiceClient() : this.getClient();
  }

  async getAuthenticatedClient(accessToken: string): Promise<SupabaseClient> {
    const supabaseUrl = this.configService.get<string>(
      'NEXT_PUBLIC_SUPABASE_URL',
    );
    const supabaseKey = this.configService.get<string>(
      'NEXT_PUBLIC_SUPABASE_ANON_KEY',
    );

    const client = createClient(supabaseUrl || '', supabaseKey || '', {
      global: {
        fetch: fetchWithTimeout,
        headers: { Authorization: `Bearer ${accessToken}` },
      },
      auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false,
      },
    });

    return client;
  }
}
