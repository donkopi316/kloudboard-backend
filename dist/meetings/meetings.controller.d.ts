import { MeetingsService } from './meetings.service';
import { CreateMeetingDto } from './dto/create-meeting.dto';
export declare class MeetingsController {
    private meetingsService;
    constructor(meetingsService: MeetingsService);
    getMeetings(projectId: string, req: any): Promise<{
        meetings: any[];
    }>;
    createMeeting(projectId: string, req: any, createMeetingDto: CreateMeetingDto): Promise<{
        success: boolean;
        data: any;
    }>;
    getMeeting(meetingId: string): Promise<{
        meeting: any;
    }>;
}
//# sourceMappingURL=meetings.controller.d.ts.map