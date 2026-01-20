import { CreateFeedbackDto } from './dto/create-feedback.dto';
import { FeedbackService } from './feedback.service';
export declare class FeedbackController {
    private readonly feedbackService;
    constructor(feedbackService: FeedbackService);
    create(body: CreateFeedbackDto, req: any): Promise<{
        success: boolean;
        data: any;
    }>;
}
//# sourceMappingURL=feedback.controller.d.ts.map