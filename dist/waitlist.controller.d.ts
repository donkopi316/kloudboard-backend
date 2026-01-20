declare class WaitlistDto {
    email: string;
    creatorType: string;
    website: string;
    teamSize: string;
    reason: string;
}
export declare class WaitlistController {
    addToWaitlist(body: WaitlistDto): Promise<{
        message: string;
    }>;
}
export {};
//# sourceMappingURL=waitlist.controller.d.ts.map