import { Module } from '@nestjs/common';
import { WaitlistController } from './waitlist.controller';
import { WaitlistCountController } from './waitlist-count.controller';
import { SupabaseModule } from '../supabase/supabase.module';

@Module({
  imports: [SupabaseModule],
  controllers: [WaitlistController, WaitlistCountController],
})
export class WaitlistModule {}
