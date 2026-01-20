import { BetaService } from './beta.service';
import { BetaSignupDto } from './dto/beta-signup.dto';
import { SupabaseService } from '../supabase/supabase.service';
export declare class BetaController {
    private betaService;
    private supabaseService;
    constructor(betaService: BetaService, supabaseService: SupabaseService);
    signup(betaSignupDto: BetaSignupDto): Promise<{
        success: boolean;
        message: string;
    }>;
    checkStatus(emailParam: string | undefined, req: any): Promise<{
        status: string;
    }>;
}
//# sourceMappingURL=beta.controller.d.ts.map