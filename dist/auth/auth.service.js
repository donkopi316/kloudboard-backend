"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuthService = void 0;
const common_1 = require("@nestjs/common");
const jwt_1 = require("@nestjs/jwt");
const supabase_service_1 = require("../supabase/supabase.service");
let AuthService = class AuthService {
    constructor(supabaseService, jwtService) {
        this.supabaseService = supabaseService;
        this.jwtService = jwtService;
    }
    async signUp(signUpDto) {
        try {
            const supabase = this.supabaseService.getClient();
            const { data, error } = await supabase.auth.signUp({
                email: signUpDto.email,
                password: signUpDto.password,
                options: {
                    emailRedirectTo: `http://localhost:3000/auth/callback`,
                },
            });
            if (error) {
                console.error('[AUTH SERVICE] Signup error:', error);
                throw new common_1.BadRequestException(error?.message || 'Sign up failed');
            }
            return {
                success: true,
                message: 'Sign up successful. Please check your email to confirm your account.',
                data: {
                    user: {
                        id: data.user?.id || '',
                        email: data.user?.email || '',
                        user_metadata: data.user?.user_metadata || {},
                    },
                },
            };
        }
        catch (error) {
            const isNetworkError = error?.code === 'UND_ERR_CONNECT_TIMEOUT' ||
                error?.code === 'TIMEOUT' ||
                error?.cause?.code === 'UND_ERR_CONNECT_TIMEOUT' ||
                error?.cause?.code === 'EAI_AGAIN' ||
                error?.cause?.code === 'ENOTFOUND' ||
                error?.message?.includes('timeout') ||
                error?.message?.includes('fetch failed') ||
                error?.message?.includes('getaddrinfo') ||
                error?.cause?.syscall === 'getaddrinfo';
            if (isNetworkError) {
                throw new common_1.HttpException({
                    statusCode: 503,
                    message: 'Unable to connect to authentication service. Please check your internet connection and try again.',
                    error: 'Service Unavailable',
                }, common_1.HttpStatus.SERVICE_UNAVAILABLE);
            }
            if (!(error instanceof common_1.BadRequestException)) {
                console.error('[AUTH SERVICE] Signup failed:', error);
            }
            throw new common_1.BadRequestException(error instanceof common_1.BadRequestException ? error.message : 'Sign up failed');
        }
    }
    async signIn(signInDto) {
        try {
            const supabase = this.supabaseService.getClient();
            const { data, error } = await supabase.auth.signInWithPassword({
                email: signInDto.email,
                password: signInDto.password,
            });
            if (error) {
                console.error('[AUTH SERVICE] Supabase sign in error:', error);
                if (error.message?.includes('Email not confirmed') || error.message?.includes('email_not_confirmed')) {
                    throw new common_1.UnauthorizedException('Please check your email and confirm your account before signing in.');
                }
                if (error.message?.includes('Invalid login credentials') || error.message?.includes('invalid_credentials')) {
                    throw new common_1.UnauthorizedException('Invalid email or password');
                }
                throw new common_1.UnauthorizedException(error.message || 'Invalid email or password');
            }
            if (!data.session || !data.user?.id || !data.user?.email) {
                throw new common_1.UnauthorizedException('Invalid email or password');
            }
            return {
                success: true,
                message: 'Sign in successful',
                data: {
                    user: {
                        id: data.user.id,
                        email: data.user.email,
                        user_metadata: data.user?.user_metadata || {},
                    },
                    session: {
                        access_token: data.session.access_token,
                        refresh_token: data.session.refresh_token,
                        expires_in: data.session.expires_in,
                    },
                },
            };
        }
        catch (error) {
            const isNetworkError = error?.code === 'UND_ERR_CONNECT_TIMEOUT' ||
                error?.code === 'TIMEOUT' ||
                error?.cause?.code === 'UND_ERR_CONNECT_TIMEOUT' ||
                error?.cause?.code === 'EAI_AGAIN' ||
                error?.cause?.code === 'ENOTFOUND' ||
                error?.message?.includes('timeout') ||
                error?.message?.includes('fetch failed') ||
                error?.message?.includes('getaddrinfo') ||
                error?.name === 'AbortError' ||
                error?.cause?.syscall === 'getaddrinfo';
            if (isNetworkError) {
                throw new common_1.HttpException({
                    statusCode: 503,
                    message: 'Unable to connect to authentication service. Please check your internet connection and try again.',
                    error: 'Service Unavailable',
                }, common_1.HttpStatus.SERVICE_UNAVAILABLE);
            }
            if (error instanceof common_1.UnauthorizedException) {
                throw error;
            }
            console.error('[AUTH SERVICE] Sign in error:', error);
            throw new common_1.UnauthorizedException(error?.message || 'Sign in failed');
        }
    }
    async getMe(data) {
        try {
            const userId = data.user?.userId || data.user?.id;
            const userEmail = data.user?.email;
            if (!userId || !userEmail) {
                throw new common_1.UnauthorizedException('User not authenticated');
            }
            return {
                success: true,
                data: {
                    user: {
                        id: userId,
                        email: userEmail,
                        user_metadata: {
                            ...(data.user.user_metadata || {}),
                            betaData: data.betaData,
                        },
                    },
                },
            };
        }
        catch (error) {
            if (error instanceof common_1.UnauthorizedException) {
                throw error;
            }
            console.error('[AUTH SERVICE] getMe error:', error);
            throw new common_1.UnauthorizedException('Failed to get user profile');
        }
    }
    async refreshToken(refreshToken) {
        try {
            const supabase = this.supabaseService.getClient();
            const { data, error } = await supabase.auth.refreshSession({
                refresh_token: refreshToken,
            });
            if (error || !data.session || !data.user?.id || !data.user?.email) {
                throw new common_1.UnauthorizedException('Invalid refresh token');
            }
            return {
                success: true,
                message: 'Token refreshed successfully',
                data: {
                    user: {
                        id: data.user.id,
                        email: data.user.email,
                        user_metadata: data.user?.user_metadata || {},
                    },
                    session: {
                        access_token: data.session.access_token,
                        refresh_token: data.session.refresh_token,
                        expires_in: data.session.expires_in,
                    },
                },
            };
        }
        catch (error) {
            throw new common_1.UnauthorizedException(error instanceof common_1.UnauthorizedException
                ? error.message
                : 'Token refresh failed');
        }
    }
    async signOut(authHeader) {
        try {
            const supabase = this.supabaseService.getClient();
            const { error } = await supabase.auth.signOut();
            if (error) {
                throw new common_1.BadRequestException(error.message || 'Sign out failed');
            }
            return {
                success: true,
                message: 'Sign out successful',
            };
        }
        catch (error) {
            throw new common_1.BadRequestException(error instanceof common_1.BadRequestException
                ? error.message
                : 'Sign out failed');
        }
    }
    async exchangeCodeForSession(code) {
        try {
            const supabase = this.supabaseService.getClient();
            const { data, error } = await supabase.auth.exchangeCodeForSession(code);
            if (error || !data.session || !data.user) {
                throw new common_1.BadRequestException(error?.message || 'Failed to exchange code for session');
            }
            return {
                success: true,
                message: 'Session established',
                data: {
                    user: {
                        id: data.user.id || '',
                        email: data.user.email || '',
                        user_metadata: data.user?.user_metadata || {},
                    },
                    session: {
                        access_token: data.session.access_token,
                        refresh_token: data.session.refresh_token,
                        expires_in: data.session.expires_in,
                    },
                },
            };
        }
        catch (error) {
            console.error('[AUTH SERVICE] Code exchange failed:', error);
            throw new common_1.BadRequestException(error instanceof common_1.BadRequestException
                ? error.message
                : 'Code exchange failed');
        }
    }
};
exports.AuthService = AuthService;
exports.AuthService = AuthService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [supabase_service_1.SupabaseService,
        jwt_1.JwtService])
], AuthService);
//# sourceMappingURL=auth.service.js.map