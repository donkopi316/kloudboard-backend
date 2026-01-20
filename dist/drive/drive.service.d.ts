import { SupabaseService } from '../supabase/supabase.service';
import { B2Service } from '../storage/b2.service';
interface CreateFolderDto {
    name: string;
    parentId?: string | null;
}
export declare class DriveService {
    private readonly supabase;
    private readonly b2;
    constructor(supabase: SupabaseService, b2: B2Service);
    getFiles(projectId: string, userId: string, accessToken?: string, parentId?: string, searchQuery?: string): Promise<{
        files: any[];
    }>;
    getFile(projectId: string, fileId: string, userId: string, accessToken?: string): Promise<{
        file: any;
    }>;
    createFolder(projectId: string, body: CreateFolderDto, userId: string, accessToken?: string): Promise<any>;
    uploadFile(params: {
        projectId: string;
        userId: string;
        accessToken?: string | null;
        file: {
            originalname: string;
            mimetype: string;
            size: number;
            buffer: Buffer;
        };
        parentId?: string | null;
    }): Promise<{
        error: string;
        code: string;
        message: string;
        file?: undefined;
    } | {
        file: any;
        error?: undefined;
        code?: undefined;
        message?: undefined;
    }>;
    updateFile(projectId: string, fileId: string, body: {
        name?: string;
    }, userId: string, accessToken?: string): Promise<{
        success: boolean;
        file: any;
    }>;
    deleteFile(projectId: string, fileId: string, userId: string, accessToken?: string): Promise<{
        success: boolean;
    }>;
}
export {};
//# sourceMappingURL=drive.service.d.ts.map