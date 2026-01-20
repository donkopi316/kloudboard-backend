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
exports.DriveService = void 0;
const common_1 = require("@nestjs/common");
const supabase_service_1 = require("../supabase/supabase.service");
const b2_service_1 = require("../storage/b2.service");
let DriveService = class DriveService {
    constructor(supabase, b2) {
        this.supabase = supabase;
        this.b2 = b2;
    }
    async getFiles(projectId, userId, accessToken, parentId, searchQuery) {
        try {
            const supabase = accessToken
                ? await this.supabase.getAuthenticatedClient(accessToken)
                : this.supabase.getClient();
            let query = supabase
                .from('drive_files')
                .select('*')
                .eq('project_id', projectId);
            if (parentId) {
                query = query.eq('parent_id', parentId);
            }
            else {
                query = query.is('parent_id', null);
            }
            if (searchQuery) {
                query = query.ilike('name', `%${searchQuery}%`);
            }
            const { data: files, error } = await query.order('created_at', { ascending: false });
            if (error) {
                return { files: [] };
            }
            return { files: files || [] };
        }
        catch {
            return { files: [] };
        }
    }
    async getFile(projectId, fileId, userId, accessToken) {
        const supabase = accessToken
            ? await this.supabase.getAuthenticatedClient(accessToken)
            : this.supabase.getClient();
        const { data: file, error } = await supabase
            .from('drive_files')
            .select('*')
            .eq('id', fileId)
            .eq('project_id', projectId)
            .single();
        if (error || !file) {
            throw new common_1.NotFoundException('File not found');
        }
        return { file };
    }
    async createFolder(projectId, body, userId, accessToken) {
        const name = (body.name || '').trim();
        const parentId = body.parentId ?? null;
        if (!name) {
            return { error: 'Folder name is required' };
        }
        try {
            const supabase = accessToken
                ? await this.supabase.getAuthenticatedClient(accessToken)
                : this.supabase.getClient();
            const { data, error } = await supabase
                .from('project_folders')
                .insert({
                project_id: projectId,
                name,
                parent_id: parentId,
                created_by: userId,
            })
                .select()
                .single();
            if (error) {
                if (error.code === '42P01') {
                    return {
                        id: 'temp-folder-' + Date.now().toString(),
                        name,
                        parent_id: parentId,
                        project_id: projectId,
                        created_by: userId,
                    };
                }
                return { error: error.message };
            }
            return data;
        }
        catch (error) {
            return { error: error?.message || 'Failed to create folder' };
        }
    }
    async uploadFile(params) {
        const { projectId, userId, accessToken, file } = params;
        const parentId = params.parentId && params.parentId.trim() ? params.parentId.trim() : null;
        if (!file?.buffer || !file.originalname) {
            throw new common_1.BadRequestException('No file provided');
        }
        const MAX_FILE_SIZE = 100 * 1024 * 1024;
        if (file.size > MAX_FILE_SIZE) {
            throw new common_1.BadRequestException('File too large. Maximum size is 100MB.');
        }
        const authClient = accessToken
            ? await this.supabase.getAuthenticatedClient(accessToken)
            : this.supabase.getClient();
        const [{ data: membership }, { data: project, error: projectError }] = await Promise.all([
            authClient
                .from('project_members')
                .select('id')
                .eq('project_id', projectId)
                .eq('user_id', userId)
                .maybeSingle(),
            authClient.from('projects').select('user_id').eq('id', projectId).single(),
        ]);
        if (projectError || !project) {
            throw new common_1.NotFoundException('Project not found');
        }
        const isOwner = project.user_id === userId;
        const isMember = !!membership;
        if (!isOwner && !isMember) {
            throw new common_1.BadRequestException('Not a project member');
        }
        const serviceClient = this.supabase.getServiceClient();
        const { data: storageData } = await serviceClient
            .from('drive_files')
            .select('size')
            .eq('project_id', projectId)
            .eq('trashed', false);
        const usedBytes = (storageData || []).reduce((sum, f) => sum + (f?.size || 0), 0);
        const DEFAULT_LIMIT = 10 * 1024 * 1024 * 1024;
        if (usedBytes + file.size > DEFAULT_LIMIT) {
            return {
                error: 'Storage limit reached',
                code: 'STORAGE_LIMIT_EXCEEDED',
                message: "You're out of storage. Free up space or add more storage.",
            };
        }
        const timestamp = Date.now();
        const sanitizedName = file.originalname.replace(/[^a-zA-Z0-9.-]/g, '_');
        const storagePath = `${projectId}/${timestamp}_${sanitizedName}`;
        await this.b2.uploadFile(b2_service_1.B2_BUCKETS.DRIVE_FILES, storagePath, file.buffer, file.mimetype || 'application/octet-stream', { skipTypeValidation: true });
        const { data: driveFile, error: dbError } = await serviceClient
            .from('drive_files')
            .insert({
            project_id: projectId,
            parent_id: parentId,
            name: file.originalname,
            type: 'file',
            mime_type: file.mimetype,
            size: file.size,
            storage_path: storagePath,
            uploaded_by: userId,
            trashed: false,
        })
            .select()
            .single();
        if (dbError || !driveFile) {
            await this.b2.deleteFile(b2_service_1.B2_BUCKETS.DRIVE_FILES, storagePath).catch(() => { });
            throw new Error(dbError?.message || 'Failed to create file record');
        }
        const url = await this.b2.getSignedDownloadUrl(b2_service_1.B2_BUCKETS.DRIVE_FILES, storagePath, 3600);
        return { file: { ...driveFile, url } };
    }
    async updateFile(projectId, fileId, body, userId, accessToken) {
        const supabase = accessToken
            ? await this.supabase.getAuthenticatedClient(accessToken)
            : this.supabase.getClient();
        const updateData = {};
        if (body.name) {
            updateData.name = body.name;
        }
        updateData.updated_at = new Date().toISOString();
        const { data, error } = await supabase
            .from('drive_files')
            .update(updateData)
            .eq('id', fileId)
            .eq('project_id', projectId)
            .select()
            .single();
        if (error || !data) {
            throw new common_1.NotFoundException('File not found');
        }
        return { success: true, file: data };
    }
    async deleteFile(projectId, fileId, userId, accessToken) {
        const supabase = accessToken
            ? await this.supabase.getAuthenticatedClient(accessToken)
            : this.supabase.getClient();
        const { error } = await supabase
            .from('drive_files')
            .delete()
            .eq('id', fileId)
            .eq('project_id', projectId);
        if (error) {
            throw new Error(`Failed to delete file: ${error.message}`);
        }
        return { success: true };
    }
};
exports.DriveService = DriveService;
exports.DriveService = DriveService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [supabase_service_1.SupabaseService,
        b2_service_1.B2Service])
], DriveService);
//# sourceMappingURL=drive.service.js.map