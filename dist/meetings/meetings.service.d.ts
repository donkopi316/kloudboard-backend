import { SupabaseService } from '../supabase/supabase.service';
import { CreateMeetingDto } from './dto/create-meeting.dto';
export declare class MeetingsService {
    private supabaseService;
    constructor(supabaseService: SupabaseService);
    getMeetings(projectId: string, userId: string, accessToken?: string): Promise<{
        meetings: any[];
    }>;
    createMeeting(projectId: string, userId: string, createMeetingDto: CreateMeetingDto): Promise<{
        success: boolean;
        data: any;
    }>;
    getMeeting(meetingId: string): Promise<{
        meeting: any;
    }>;
}
//# sourceMappingURL=meetings.service.d.ts.map