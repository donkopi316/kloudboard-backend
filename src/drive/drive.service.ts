import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { B2Service, B2_BUCKETS } from '../storage/b2.service';

interface CreateFolderDto {
  name: string;
  parentId?: string | null;
}

@Injectable()
export class DriveService {
  constructor(
    private readonly supabase: SupabaseService,
    private readonly b2: B2Service,
  ) { }


  async getFiles(
    projectId: string,
    userId: string,
    accessToken?: string,
    parentId?: string,
    searchQuery?: string,
  ) {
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
      } else {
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
    } catch {
      return { files: [] };
    }
  }


  /** List non-trashed folders for the project (id, name, parent_id). */
  async getFolders(
    projectId: string,
    userId: string,
    accessToken?: string,
  ) {
    const authClient = accessToken
      ? await this.supabase.getAuthenticatedClient(accessToken)
      : this.supabase.getClient();

    const [{ data: membership }, { data: project, error: projectError }] =
      await Promise.all([
        authClient
          .from('project_members')
          .select('id')
          .eq('project_id', projectId)
          .eq('user_id', userId)
          .maybeSingle(),
        authClient.from('projects').select('user_id').eq('id', projectId).single(),
      ]);

    if (projectError || !project) {
      throw new NotFoundException('Project not found');
    }

    const isOwner = project.user_id === userId;
    const isMember = !!membership;
    if (!isOwner && !isMember) {
      throw new BadRequestException('Not a project member');
    }

    const serviceClient = this.supabase.getServiceClient();
    const { data: folders, error } = await serviceClient
      .from('drive_files')
      .select('id, name, parent_id')
      .eq('project_id', projectId)
      .eq('type', 'folder')
      .eq('trashed', false)
      .order('name', { ascending: true });

    if (error) {
      return { folders: [] };
    }
    return { folders: folders ?? [] };
  }

  /** Copy a file from a chat-attachment URL into drive. */
  async copyFromUrl(
    projectId: string,
    userId: string,
    accessToken: string | undefined,
    body: {
      sourceUrl: string;
      fileName: string;
      parentId?: string | null;
      mimeType?: string | null;
      prefix?: string | null;
    },
  ) {
    const { sourceUrl, fileName } = body;
    if (!sourceUrl || typeof sourceUrl !== 'string' || !fileName || typeof fileName !== 'string') {
      throw new BadRequestException('sourceUrl and fileName are required');
    }

    const parentId =
      body.parentId != null && String(body.parentId).trim()
        ? String(body.parentId).trim()
        : null;
    const finalFileName =
      body.prefix && typeof body.prefix === 'string' && body.prefix.trim()
        ? `${body.prefix.trim()}${fileName}`
        : fileName;

    let parsed: URL;
    try {
      parsed = new URL(sourceUrl.trim());
    } catch {
      throw new BadRequestException('Invalid sourceUrl');
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new BadRequestException('Invalid protocol');
    }
    const host = parsed.hostname.toLowerCase();
    if (!host.includes('backblazeb2.com')) {
      throw new BadRequestException('Origin not allowed');
    }
    const pathParts = parsed.pathname.split('/').filter(Boolean);
    if (pathParts.length < 2 || pathParts[0] !== B2_BUCKETS.CHAT_ATTACHMENTS) {
      throw new BadRequestException('Invalid attachment path');
    }
    const key = pathParts.slice(1).join('/');

    const authClient = accessToken
      ? await this.supabase.getAuthenticatedClient(accessToken)
      : this.supabase.getClient();

    const [{ data: membership }, { data: project, error: projectError }] =
      await Promise.all([
        authClient
          .from('project_members')
          .select('id')
          .eq('project_id', projectId)
          .eq('user_id', userId)
          .maybeSingle(),
        authClient.from('projects').select('user_id').eq('id', projectId).single(),
      ]);

    if (projectError || !project) {
      throw new NotFoundException('Project not found');
    }

    const isOwner = project.user_id === userId;
    const isMember = !!membership;
    if (!isOwner && !isMember) {
      throw new BadRequestException('Not a project member');
    }

    const { buffer, contentType: fetchedContentType } = await this.b2.getObjectBuffer(
      B2_BUCKETS.CHAT_ATTACHMENTS,
      key,
    );

    const contentType =
      (fetchedContentType?.split(';')[0]?.trim()) ||
      (body.mimeType && typeof body.mimeType === 'string' ? body.mimeType : null) ||
      'application/octet-stream';

    const serviceClient = this.supabase.getServiceClient();
    const { data: storageData } = await serviceClient
      .from('drive_files')
      .select('size')
      .eq('project_id', projectId)
      .eq('trashed', false);

    const usedBytes = (storageData || []).reduce(
      (sum: number, f: any) => sum + (f?.size || 0),
      0,
    );
    const DEFAULT_LIMIT = 10 * 1024 * 1024 * 1024;
    if (usedBytes + buffer.length > DEFAULT_LIMIT) {
      throw new BadRequestException(
        "You're out of storage. Free up space or add more storage.",
      );
    }

    const timestamp = Date.now();
    const sanitizedName = finalFileName.replace(/[^a-zA-Z0-9.-]/g, '_');
    const storagePath = `${projectId}/${timestamp}_${sanitizedName}`;

    await this.b2.uploadFile(
      B2_BUCKETS.DRIVE_FILES,
      storagePath,
      buffer,
      contentType,
      { skipTypeValidation: true },
    );

    const { data: driveFile, error: dbError } = await serviceClient
      .from('drive_files')
      .insert({
        project_id: projectId,
        parent_id: parentId,
        name: finalFileName,
        type: 'file',
        mime_type: contentType,
        size: buffer.length,
        storage_path: storagePath,
        uploaded_by: userId,
        trashed: false,
      })
      .select()
      .single();

    if (dbError || !driveFile) {
      await this.b2.deleteFile(B2_BUCKETS.DRIVE_FILES, storagePath).catch(() => {});
      throw new Error(dbError?.message || 'Failed to create file record');
    }

    const url = await this.b2.getSignedDownloadUrl(
      B2_BUCKETS.DRIVE_FILES,
      storagePath,
      3600,
    );

    return { file: { ...driveFile, url } };
  }

  async getFile(
    projectId: string,
    fileId: string,
    userId: string,
    accessToken?: string,
  ) {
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
      throw new NotFoundException('File not found');
    }

    return { file };
  }


  async createFolder(
    projectId: string,
    body: CreateFolderDto,
    userId: string,
    accessToken?: string,
  ) {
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
    } catch (error: any) {
      return { error: error?.message || 'Failed to create folder' };
    }
  }


  async uploadFile(params: {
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
  }) {
    const { projectId, userId, accessToken, file } = params;
    const parentId =
      params.parentId && params.parentId.trim() ? params.parentId.trim() : null;

    if (!file?.buffer || !file.originalname) {
      throw new BadRequestException('No file provided');
    }

    const MAX_FILE_SIZE = 100 * 1024 * 1024;
    if (file.size > MAX_FILE_SIZE) {
      throw new BadRequestException('File too large. Maximum size is 100MB.');
    }

    const authClient = accessToken
      ? await this.supabase.getAuthenticatedClient(accessToken)
      : this.supabase.getClient();

    const [{ data: membership }, { data: project, error: projectError }] =
      await Promise.all([
        authClient
          .from('project_members')
          .select('id')
          .eq('project_id', projectId)
          .eq('user_id', userId)
          .maybeSingle(),
        authClient.from('projects').select('user_id').eq('id', projectId).single(),
      ]);

    if (projectError || !project) {
      throw new NotFoundException('Project not found');
    }

    const isOwner = project.user_id === userId;
    const isMember = !!membership;
    if (!isOwner && !isMember) {
      throw new BadRequestException('Not a project member');
    }

    const serviceClient = this.supabase.getServiceClient();

    const { data: storageData } = await serviceClient
      .from('drive_files')
      .select('size')
      .eq('project_id', projectId)
      .eq('trashed', false);

    const usedBytes = (storageData || []).reduce(
      (sum, f: any) => sum + (f?.size || 0),
      0,
    );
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

    await this.b2.uploadFile(
      B2_BUCKETS.DRIVE_FILES,
      storagePath,
      file.buffer,
      file.mimetype || 'application/octet-stream',
      { skipTypeValidation: true },
    );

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
      await this.b2.deleteFile(B2_BUCKETS.DRIVE_FILES, storagePath).catch(() => { });
      throw new Error(dbError?.message || 'Failed to create file record');
    }

    const url = await this.b2.getSignedDownloadUrl(
      B2_BUCKETS.DRIVE_FILES,
      storagePath,
      3600,
    );

    return { file: { ...driveFile, url } };
  }


  async updateFile(
    projectId: string,
    fileId: string,
    body: { name?: string },
    userId: string,
    accessToken?: string,
  ) {
    const supabase = accessToken
      ? await this.supabase.getAuthenticatedClient(accessToken)
      : this.supabase.getClient();

    const updateData: any = {};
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
      throw new NotFoundException('File not found');
    }

    return { success: true, file: data };
  }


  async deleteFile(
    projectId: string,
    fileId: string,
    userId: string,
    accessToken?: string,
  ) {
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
}
