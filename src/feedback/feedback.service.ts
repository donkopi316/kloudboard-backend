import { Injectable } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';

@Injectable()
export class FeedbackService {
  constructor(private readonly supabaseService: SupabaseService) { }

  async createFeedback(params: {
    userId: string;
    message: string;
    pageUrl?: string;
    userAgent?: string;
  }) {
    const serviceClient = this.supabaseService.getServiceClient();

    const { data, error } = await serviceClient
      .from('feedback')
      .insert({
        user_id: params.userId,
        message: params.message,
        page_url: params.pageUrl || '',
        user_agent: params.userAgent || '',
      })
      .select()
      .single();

    if (error) {
      throw error;
    }

    return data;
  }
}

