import { EventsService } from './events.service';
import { CreateEventDto } from './dto/create-event.dto';
import { UpdateEventDto } from './dto/update-event.dto';
export declare class EventsController {
    private eventsService;
    constructor(eventsService: EventsService);
    getEvents(projectId: string, req: any): Promise<{
        events: any[];
    }>;
    createEvent(projectId: string, req: any, createEventDto: CreateEventDto): Promise<{
        success: boolean;
        data: any;
    }>;
    updateEvent(eventId: string, req: any, updateEventDto: UpdateEventDto): Promise<{
        success: boolean;
        data: any;
    }>;
    deleteEvent(eventId: string, req: any): Promise<{
        success: boolean;
    }>;
}
//# sourceMappingURL=events.controller.d.ts.map