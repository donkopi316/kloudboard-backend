import { JwtService } from '@nestjs/jwt';
import { SupabaseService } from '../supabase/supabase.service';
import { SignUpDto } from './dto/sign-up.dto';
import { SignInDto } from './dto/sign-in.dto';
import { AuthResponseDto } from './dto/auth-response.dto';
export declare class AuthService {
    private supabaseService;
    private jwtService;
    constructor(supabaseService: SupabaseService, jwtService: JwtService);
    signUp(signUpDto: SignUpDto): Promise<AuthResponseDto>;
    signIn(signInDto: SignInDto): Promise<AuthResponseDto>;
    getMe(data: any): Promise<AuthResponseDto>;
    refreshToken(refreshToken: string): Promise<AuthResponseDto>;
    signOut(authHeader?: string): Promise<AuthResponseDto>;
    exchangeCodeForSession(code: string): Promise<AuthResponseDto>;
}
//# sourceMappingURL=auth.service.d.ts.map