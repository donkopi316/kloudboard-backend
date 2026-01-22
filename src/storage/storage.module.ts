import { Module } from '@nestjs/common';
import { B2Service } from './b2.service';
import { StorageController } from './storage.controller';
import { StorageService } from './storage.service';
import { SupabaseModule } from '../supabase/supabase.module';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [SupabaseModule, AuthModule],
  controllers: [StorageController],
  providers: [B2Service, StorageService],
  exports: [B2Service, StorageService],
})
export class StorageModule { }
