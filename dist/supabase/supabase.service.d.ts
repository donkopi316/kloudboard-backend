import { ConfigService } from '@nestjs/config';
import { SupabaseClient } from '@supabase/supabase-js';
export declare class SupabaseService {
    private configService;
    private supabase;
    private serviceClient;
    constructor(configService: ConfigService);
    getClient(): SupabaseClient;
    getServiceClient(): SupabaseClient;
    getClientWithRLS(bypassRLS?: boolean): SupabaseClient;
    getAuthenticatedClient(accessToken: string): Promise<SupabaseClient>;
}
//# sourceMappingURL=supabase.service.d.ts.map