import { Module } from '@nestjs/common';
import { DriveController } from './drive.controller';
import { DriveFoldersController } from './drive-folders.controller';
import { DriveCopyFromUrlController } from './drive-copy-from-url.controller';
import { DriveService } from './drive.service';
import { SupabaseModule } from '../supabase/supabase.module';
import { AuthModule } from '../auth/auth.module';
import { StorageModule } from '../storage/storage.module';

@Module({
  imports: [SupabaseModule, AuthModule, StorageModule],
  controllers: [
    DriveController,
    DriveFoldersController,
    DriveCopyFromUrlController,
  ],
  providers: [DriveService],
})
export class DriveModule { }
