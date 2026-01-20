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
exports.B2Service = exports.B2_BUCKETS = void 0;
const common_1 = require("@nestjs/common");
const config_1 = require("@nestjs/config");
const client_s3_1 = require("@aws-sdk/client-s3");
const s3_request_presigner_1 = require("@aws-sdk/s3-request-presigner");
exports.B2_BUCKETS = {
    DRIVE_FILES: 'kloudboard-drive-files',
    CHAT_ATTACHMENTS: 'kloudboard-chat-attachments',
    USER_AVATARS: 'kloudboard-user-avatars',
    PROJECT_LOGOS: 'kloudboard-project-logos',
    DOCUMENT_IMAGES: 'kloudboard-document-images',
};
let B2Service = class B2Service {
    constructor(configService) {
        this.configService = configService;
        this.MAX_FILE_SIZE = 100 * 1024 * 1024;
        this.ALLOWED_MIME_TYPES = new Set([
            'image/jpeg',
            'image/png',
            'image/gif',
            'image/webp',
            'image/svg+xml',
            'application/pdf',
            'text/plain',
            'text/csv',
            'text/markdown',
            'application/msword',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'application/vnd.ms-excel',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'video/mp4',
            'video/webm',
            'video/quicktime',
            'audio/mpeg',
            'audio/wav',
            'audio/ogg',
        ]);
        const endpoint = this.configService.get('B2_ENDPOINT');
        const accessKeyId = this.configService.get('B2_APPLICATION_KEY_ID');
        const secretAccessKey = this.configService.get('B2_APPLICATION_KEY');
        const region = this.configService.get('B2_REGION');
        if (!endpoint || !accessKeyId || !secretAccessKey) {
            throw new Error('Missing B2 configuration. Required: B2_ENDPOINT, B2_APPLICATION_KEY_ID, B2_APPLICATION_KEY');
        }
        this.s3Client = new client_s3_1.S3Client({
            endpoint,
            region: region || 'us-west-004',
            credentials: {
                accessKeyId,
                secretAccessKey,
            },
            forcePathStyle: true,
        });
    }
    async uploadFile(bucket, key, body, contentType, options) {
        if (key.includes('..') || key.startsWith('/')) {
            throw new common_1.BadRequestException('Invalid file key');
        }
        if (!options?.skipTypeValidation &&
            !this.ALLOWED_MIME_TYPES.has(contentType)) {
            throw new common_1.BadRequestException(`File type not allowed: ${contentType}`);
        }
        if (body instanceof Buffer && body.length > this.MAX_FILE_SIZE) {
            throw new common_1.BadRequestException('File too large');
        }
        try {
            const command = new client_s3_1.PutObjectCommand({
                Bucket: bucket,
                Key: key,
                Body: body,
                ContentType: contentType,
                CacheControl: options?.cacheControl || 'max-age=31536000',
                Metadata: options?.metadata,
            });
            await this.s3Client.send(command);
            const endpoint = this.configService.get('B2_ENDPOINT');
            const baseUrl = endpoint ? endpoint.replace(/\/$/, '') : '';
            const url = `${baseUrl}/${bucket}/${key}`;
            return { key, bucket, url };
        }
        catch (error) {
            const message = error instanceof Error ? error.message : 'Unknown error';
            throw new common_1.BadRequestException(`Failed to upload file: ${message}`);
        }
    }
    async getSignedDownloadUrl(bucket, key, expiresInSeconds = 3600) {
        const safeExpiry = Math.min(expiresInSeconds, 86400);
        if (key.includes('..') || key.startsWith('/')) {
            throw new common_1.BadRequestException('Invalid file key');
        }
        try {
            const command = new client_s3_1.GetObjectCommand({
                Bucket: bucket,
                Key: key,
            });
            return await (0, s3_request_presigner_1.getSignedUrl)(this.s3Client, command, {
                expiresIn: safeExpiry,
            });
        }
        catch (error) {
            const message = error instanceof Error ? error.message : 'Unknown error';
            throw new common_1.BadRequestException(`Failed to generate signed URL: ${message}`);
        }
    }
    async getSignedUploadUrl(bucket, key, contentType, expiresInSeconds = 3600) {
        const safeExpiry = Math.min(expiresInSeconds, 86400);
        if (key.includes('..') || key.startsWith('/')) {
            throw new common_1.BadRequestException('Invalid file key');
        }
        try {
            const command = new client_s3_1.PutObjectCommand({
                Bucket: bucket,
                Key: key,
                ContentType: contentType,
            });
            return await (0, s3_request_presigner_1.getSignedUrl)(this.s3Client, command, {
                expiresIn: safeExpiry,
            });
        }
        catch (error) {
            const message = error instanceof Error ? error.message : 'Unknown error';
            throw new common_1.BadRequestException(`Failed to generate signed upload URL: ${message}`);
        }
    }
    async deleteFile(bucket, key) {
        if (key.includes('..') || key.startsWith('/')) {
            throw new common_1.BadRequestException('Invalid file key');
        }
        try {
            const command = new client_s3_1.DeleteObjectCommand({
                Bucket: bucket,
                Key: key,
            });
            await this.s3Client.send(command);
        }
        catch (error) {
        }
    }
    async deleteMultipleFiles(bucket, keys) {
        for (const key of keys) {
            await this.deleteFile(bucket, key);
        }
    }
    async fileExists(bucket, key) {
        if (key.includes('..') || key.startsWith('/')) {
            throw new common_1.BadRequestException('Invalid file key');
        }
        try {
            const command = new client_s3_1.HeadObjectCommand({
                Bucket: bucket,
                Key: key,
            });
            await this.s3Client.send(command);
            return true;
        }
        catch (error) {
            const isNotFound = error instanceof Error && error.name === 'NotFound';
            if (isNotFound) {
                return false;
            }
            const message = error instanceof Error ? error.message : 'Unknown error';
            throw new common_1.BadRequestException(`Failed to check file existence: ${message}`);
        }
    }
    async fileToBuffer(file) {
        const arrayBuffer = await file.arrayBuffer();
        return Buffer.from(arrayBuffer);
    }
    getPublicUrl(bucket, key) {
        const endpoint = this.configService.get('B2_ENDPOINT');
        const baseUrl = endpoint ? endpoint.replace(/\/$/, '') : '';
        return `${baseUrl}/${bucket}/${key}`;
    }
};
exports.B2Service = B2Service;
exports.B2Service = B2Service = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [config_1.ConfigService])
], B2Service);
//# sourceMappingURL=b2.service.js.map