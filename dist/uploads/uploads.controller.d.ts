import { UploadsService } from './uploads.service';
export declare class UploadsController {
    private uploadsService;
    constructor(uploadsService: UploadsService);
    uploadAvatar(req: any, file: any): Promise<{
        success: boolean;
        url: string;
        key: string;
    }>;
}
//# sourceMappingURL=uploads.controller.d.ts.map