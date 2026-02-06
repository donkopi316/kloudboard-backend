import { Injectable, BadRequestException } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { B2Service, B2_BUCKETS } from '../storage/b2.service';

const MAX_FILE_SIZE = 5 * 1024 * 1024;
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

@Injectable()
export class UploadsService {
  constructor(
    private supabaseService: SupabaseService,
    private b2Service: B2Service,
  ) { }


  async uploadAvatar(userId: string, file: any) {
    if (!file) {
      throw new BadRequestException('No file provided');
    }

    if (!ALLOWED_TYPES.includes(file.mimetype)) {
      throw new BadRequestException(
        'Invalid file type. Only JPEG, PNG, WebP, and GIF are allowed.',
      );
    }

    if (file.size > MAX_FILE_SIZE) {
      throw new BadRequestException('File too large. Maximum size is 5MB.');
    }

    const supabase = this.supabaseService.getServiceClient();

    const { data: userData } = await supabase
      .from('users')
      .select('avatar_url')
      .eq('id', userId)
      .single();

    if (userData?.avatar_url?.includes('kloudboard-user-avatars')) {
      const storagePath = `${userId}/${userData.avatar_url.split('/').pop()}`;
      await this.b2Service
        .deleteFile(B2_BUCKETS.USER_AVATARS, storagePath)
        .catch(() => { });
    }

    const fileExt = file.originalname.split('.').pop();
    const fileName = `${Date.now()}.${fileExt}`;
    const storagePath = `${userId}/${fileName}`;

    const result = await this.b2Service.uploadFile(
      B2_BUCKETS.USER_AVATARS,
      storagePath,
      file.buffer,
      file.mimetype,
      { cacheControl: 'max-age=31536000' },
    );

    const { data, error } = await supabase
      .from('users')
      .update({
        avatar_url: result.url,
        updated_at: new Date().toISOString(),
      })
      .eq('id', userId)
      .select();

    if (error) {
      throw new Error(`Failed to update user profile: ${error.message}`);
    }

    return {
      success: true,
      url: result.url,
      key: result.key,
    };
  }
}
