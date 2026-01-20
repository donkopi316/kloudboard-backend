import { InvitationsService } from './invitations.service';
export declare class InvitationsController {
    private invitationsService;
    constructor(invitationsService: InvitationsService);
    getPendingInvitations(req: any): Promise<{
        invitations: any[];
    }>;
    acceptInvitation(invitationId: string, req: any): Promise<{
        success: boolean;
        data: any;
    }>;
    declineInvitation(invitationId: string, req: any): Promise<{
        success: boolean;
        data: any;
    }>;
}
//# sourceMappingURL=invitations.controller.d.ts.map