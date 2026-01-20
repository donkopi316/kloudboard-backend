import { SupabaseService } from '../supabase/supabase.service';
export declare class CallBackService {
    private supabaseService;
    constructor(supabaseService: SupabaseService);
    callback(code: string): Promise<any>;
}
//# sourceMappingURL=callback.service.d.ts.map