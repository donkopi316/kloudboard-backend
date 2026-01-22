import { BadRequestException, Injectable } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';

@Injectable()
export class CallBackService {
  constructor(private supabaseService: SupabaseService) { }

  async callback(code: string): Promise<any> {
    const supabase = this.supabaseService.getClient();

    const { data, error } = await supabase.auth.exchangeCodeForSession(code);

    if (error) {
      throw new BadRequestException(error?.message || 'Callback failed');
    }

    return { session: data?.session };
  }
}
