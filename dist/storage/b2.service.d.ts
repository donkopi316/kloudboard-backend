import { ConfigService } from '@nestjs/config';
export declare const B2_BUCKETS: {
    readonly DRIVE_FILES: "kloudboard-drive-files";
    readonly CHAT_ATTACHMENTS: "kloudboard-chat-attachments";
    readonly USER_AVATARS: "kloudboard-user-avatars";
    readonly PROJECT_LOGOS: "kloudboard-project-logos";
    readonly DOCUMENT_IMAGES: "kloudboard-document-images";
};
export type B2Bucket = (typeof B2_BUCKETS)[keyof typeof B2_BUCKETS];
export declare class B2Service {
    private configService;
    private s3Client;
    private readonly MAX_FILE_SIZE;
    private readonly ALLOWED_MIME_TYPES;
    constructor(configService: ConfigService);
    uploadFile(bucket: B2Bucket, key: string, body: Buffer | Uint8Array, contentType: string, options?: {
        cacheControl?: string;
        metadata?: Record<string, string>;
        skipTypeValidation?: boolean;
    }): Promise<{
        key: string;
        bucket: B2Bucket;
        url: string;
    }>;
    getSignedDownloadUrl(bucket: B2Bucket, key: string, expiresInSeconds?: number): Promise<string>;
    getSignedUploadUrl(bucket: B2Bucket, key: string, contentType: string, expiresInSeconds?: number): Promise<string>;
    deleteFile(bucket: B2Bucket, key: string): Promise<void>;
    deleteMultipleFiles(bucket: B2Bucket, keys: string[]): Promise<void>;
    fileExists(bucket: B2Bucket, key: string): Promise<boolean>;
    fileToBuffer(file: File): Promise<Buffer>;
    getPublicUrl(bucket: B2Bucket, key: string): string;
}
//# sourceMappingURL=b2.service.d.ts.map