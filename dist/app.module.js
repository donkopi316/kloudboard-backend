"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AppModule = void 0;
const common_1 = require("@nestjs/common");
const config_1 = require("@nestjs/config");
const auth_module_1 = require("./auth/auth.module");
const supabase_module_1 = require("./supabase/supabase.module");
const chat_module_1 = require("./chat/chat.module");
const documents_module_1 = require("./documents/documents.module");
const projects_module_1 = require("./projects/projects.module");
const events_module_1 = require("./events/events.module");
const notifications_module_1 = require("./notifications/notifications.module");
const meetings_module_1 = require("./meetings/meetings.module");
const invitations_module_1 = require("./invitations/invitations.module");
const uploads_module_1 = require("./uploads/uploads.module");
const storage_module_1 = require("./storage/storage.module");
const callback_module_1 = require("./callback/callback.module");
const drive_module_1 = require("./drive/drive.module");
const beta_module_1 = require("./beta/beta.module");
const memory_module_1 = require("./memory/memory.module");
const economy_module_1 = require("./economy/economy.module");
const feedback_module_1 = require("./feedback/feedback.module");
let AppModule = class AppModule {
};
exports.AppModule = AppModule;
exports.AppModule = AppModule = __decorate([
    (0, common_1.Module)({
        imports: [
            config_1.ConfigModule.forRoot({
                isGlobal: true,
                envFilePath: ['.env.local', '.env'],
            }),
            supabase_module_1.SupabaseModule,
            storage_module_1.StorageModule,
            auth_module_1.AuthModule,
            chat_module_1.ChatModule,
            documents_module_1.DocumentsModule,
            projects_module_1.ProjectsModule,
            events_module_1.EventsModule,
            notifications_module_1.NotificationsModule,
            meetings_module_1.MeetingsModule,
            invitations_module_1.InvitationsModule,
            uploads_module_1.UploadsModule,
            callback_module_1.CallBackModule,
            drive_module_1.DriveModule,
            beta_module_1.BetaModule,
            memory_module_1.MemoryModule,
            economy_module_1.EconomyModule,
            feedback_module_1.FeedbackModule,
        ],
    })
], AppModule);
//# sourceMappingURL=app.module.js.map