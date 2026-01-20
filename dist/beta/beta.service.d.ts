import { SupabaseService } from '../supabase/supabase.service';
import { BetaSignupDto } from './dto/beta-signup.dto';
export declare class BetaService {
    private supabaseService;
    constructor(supabaseService: SupabaseService);
    signup(betaSignupDto: BetaSignupDto): Promise<{
        success: boolean;
        message: string;
    }>;
    checkBetaStatus(email: string): Promise<{
        status: string;
    }>;
}
//# sourceMappingURL=beta.service.d.ts.map