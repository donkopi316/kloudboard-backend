import { Module } from '@nestjs/common';
import { CallBackService } from './callback.service';
import { CallBackController } from './callback.controller';
import { SupabaseService } from '../supabase/supabase.service';

@Module({
  controllers: [CallBackController],
  providers: [CallBackService, SupabaseService],
  exports: [CallBackService],
})
export class CallBackModule { }
