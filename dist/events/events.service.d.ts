import { SupabaseService } from '../supabase/supabase.service';
import { CreateEventDto } from './dto/create-event.dto';
import { UpdateEventDto } from './dto/update-event.dto';
export declare class EventsService {
    private supabaseService;
    constructor(supabaseService: SupabaseService);
    getEvents(projectId: string, userId: string, accessToken?: string): Promise<{
        events: any[];
    }>;
    createEvent(projectId: string, userId: string, createEventDto: CreateEventDto, accessToken?: string): Promise<{
        success: boolean;
        data: any;
    }>;
    updateEvent(eventId: string, userId: string, updateEventDto: UpdateEventDto, accessToken?: string): Promise<{
        success: boolean;
        data: any;
    }>;
    deleteEvent(eventId: string, userId: string, accessToken?: string): Promise<{
        success: boolean;
    }>;
}
//# sourceMappingURL=events.service.d.ts.map