export declare class AuthResponseDto {
    success: boolean;
    message?: string;
    data?: {
        user?: {
            id: string;
            email: string;
            user_metadata?: Record<string, any>;
        };
        session?: {
            access_token: string;
            refresh_token: string;
            expires_in: number;
        };
    };
    error?: string;
}
//# sourceMappingURL=auth-response.dto.d.ts.map