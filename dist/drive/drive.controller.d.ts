import { DriveService } from './drive.service';
interface CreateFolderDto {
    name: string;
    parentId?: string | null;
}
export declare class DriveController {
    private readonly driveService;
    constructor(driveService: DriveService);
    getFiles(projectId: string, parentId: string | undefined, searchQuery: string | undefined, req: any): Promise<{
        files: any[];
    }>;
    getFile(projectId: string, fileId: string, req: any): Promise<{
        file: any;
    }>;
    createFolderOrUpload(projectId: string, body: CreateFolderDto, req: any): Promise<any>;
    updateFile(projectId: string, fileId: string, body: {
        name?: string;
    }, req: any): Promise<{
        success: boolean;
        file: any;
    }>;
    deleteFile(projectId: string, fileId: string, req: any): Promise<{
        success: boolean;
    }>;
}
export {};
//# sourceMappingURL=drive.controller.d.ts.map