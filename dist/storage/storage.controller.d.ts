import { StorageService, StorageQuota, TeamCounts } from './storage.service';
export declare class StorageController {
    private readonly storageService;
    constructor(storageService: StorageService);
    getStorageQuota(projectId: string, req: any): Promise<{
        quota: StorageQuota;
        teamCounts: TeamCounts;
    }>;
}
//# sourceMappingURL=storage.controller.d.ts.map