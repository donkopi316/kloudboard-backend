import { SupabaseService } from '../supabase/supabase.service';
export declare class FeedbackService {
    private readonly supabaseService;
    constructor(supabaseService: SupabaseService);
    createFeedback(params: {
        userId: string;
        message: string;
        pageUrl?: string;
        userAgent?: string;
    }): Promise<any>;
}
//# sourceMappingURL=feedback.service.d.ts.map