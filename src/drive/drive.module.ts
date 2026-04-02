import { Module } from '@nestjs/common';
import { DriveController } from './drive.controller';
import { DriveDocumentsController } from './drive-documents.controller';
import { DriveFoldersController } from './drive-folders.controller';
import { DriveCopyFromUrlController } from './drive-copy-from-url.controller';
import { DriveFileReviewsController } from './drive-file-reviews.controller';
import { DriveFileReviewsGuestController } from './drive-file-reviews-guest.controller';
import { DriveFileThumbnailController } from './drive-file-thumbnail.controller';
import { ReviewPresenceService } from './review-presence.service';
import { DriveService } from './drive.service';
import { SupabaseModule } from '../supabase/supabase.module';
import { AuthModule } from '../auth/auth.module';
import { StorageModule } from '../storage/storage.module';

@Module({
  imports: [SupabaseModule, AuthModule, StorageModule],
  controllers: [
    DriveController,
    DriveDocumentsController,
    DriveFoldersController,
    DriveCopyFromUrlController,
    DriveFileReviewsController,
    DriveFileReviewsGuestController,
    DriveFileThumbnailController,
  ],
  providers: [DriveService, ReviewPresenceService],
})
export class DriveModule { }
