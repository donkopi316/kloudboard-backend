import { SupabaseService } from '../supabase/supabase.service';
export declare class InvitationsService {
    private supabaseService;
    constructor(supabaseService: SupabaseService);
    getPendingInvitations(userId: string): Promise<{
        invitations: any[];
    }>;
    acceptInvitation(invitationId: string, userId: string): Promise<{
        success: boolean;
        data: any;
    }>;
    declineInvitation(invitationId: string, userId: string): Promise<{
        success: boolean;
        data: any;
    }>;
}
//# sourceMappingURL=invitations.service.d.ts.map