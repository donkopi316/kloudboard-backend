import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { resolve } from "path";
import { ScheduleModule } from "@nestjs/schedule";
import { TestController } from "./test.controller";
import { AuthModule } from "./auth/auth.module";
import { SupabaseModule } from "./supabase/supabase.module";
import { ChatModule } from "./chat/chat.module";
import { DocumentsModule } from "./documents/documents.module";
import { ProjectsModule } from "./projects/projects.module";
import { EventsModule } from "./events/events.module";
import { NotificationsModule } from "./notifications/notifications.module";
import { MeetingsModule } from "./meetings/meetings.module";
import { InvitationsModule } from "./invitations/invitations.module";
import { UploadsModule } from "./uploads/uploads.module";
import { StorageModule } from "./storage/storage.module";
import { CallBackModule } from "./callback/callback.module";
import { DriveModule } from "./drive/drive.module";
import { BetaModule } from "./beta/beta.module";
import { EmailModule } from "./email/email.module";
import { MemoryModule } from "./memory/memory.module";
import { EconomyModule } from "./economy/economy.module";
import { DotsModule } from "./dots/dots.module";
import { FeedbackModule } from "./feedback/feedback.module";
import { WaitlistModule } from "./waitlist/waitlist.module";
import { OnboardingModule } from "./onboarding/onboarding.module";
import { SocialModule } from "./social/social.module";
import { ScriptModule } from "./script/script.module";
import { ParseTransactionModule } from "./parse-transaction/parse-transaction.module";
import { UsersModule } from "./users/users.module";
import { BoardTemplatesModule } from "./board-templates/board-templates.module";
import { ImportModule } from "./import/import.module";
import { StripeModule } from "./stripe/stripe.module";
import { VoiceModule } from "./voice/voice.module";
import { AffiliateModule } from "./affiliate/affiliate.module";

@Module({
  imports: [
    ScheduleModule.forRoot(),
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [
        ".env.local",
        ".env",
        resolve(process.cwd(), "..", "kloudboard-frontend", ".env.local"),
        resolve(process.cwd(), "kloudboard-frontend", ".env.local"),
        resolve("/home/ubuntu", ".env.livekit"),
      ],
    }),
    SupabaseModule,
    StorageModule,
    AuthModule,
    ChatModule,
    DocumentsModule,
    ProjectsModule,
    EventsModule,
    NotificationsModule,
    MeetingsModule,
    InvitationsModule,
    UploadsModule,
    CallBackModule,
    DriveModule,
    BetaModule,
    EmailModule,
    MemoryModule,
    EconomyModule,
    DotsModule,
    FeedbackModule,
    WaitlistModule,
    OnboardingModule,
    SocialModule,
    ScriptModule,
    ParseTransactionModule,
    UsersModule,
    BoardTemplatesModule,
    ImportModule,
    StripeModule,
    VoiceModule,
    AffiliateModule,
  ],
  controllers: [TestController],
})
export class AppModule { }
