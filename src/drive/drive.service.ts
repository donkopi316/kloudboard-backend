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

interface CreateDocumentDto {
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
    starredOnly?: boolean,
    sharedOnly?: boolean,
    trashedOnly?: boolean,
    allFilesOnly?: boolean,
    limit?: number,
    userEmail?: string | null,
  ) {
    try {
      const supabase = accessToken
        ? await this.supabase.getAuthenticatedClient(accessToken)
        : this.supabase.getClient();

      const serviceClient = this.supabase.getServiceClient();

      const safeLimit = (() => {
        const DEFAULT_LIMIT = 100;
        const MAX_LIMIT = 500;
        if (!Number.isFinite(limit as number)) return DEFAULT_LIMIT;
        const n = Number(limit);
        if (!Number.isFinite(n) || n <= 0) return DEFAULT_LIMIT;
        return Math.min(Math.max(1, Math.trunc(n)), MAX_LIMIT);
      })();

      // Shared root: flat aggregate. With parentId, fall through to folder listing below.
      if (sharedOnly && !parentId) {
        // 1) Folders shared with the user via drive_folder_permissions
        const { data: permRows } = await serviceClient
          .from('drive_folder_permissions')
          .select('folder_id')
          .eq('project_id', projectId)
          .or(`user_id.eq.${userId},user_id.is.null`);

        const folderIds = [...new Set((permRows as any[] || []).map((r: any) => r.folder_id).filter(Boolean))];

        let sharedFolders: any[] = [];
        if (folderIds.length > 0) {
          const { data: sharedFolderFiles } = await serviceClient
            .from('drive_files')
            .select(
              'id, project_id, name, type, mime_type, size, storage_path, uploaded_by, parent_id, starred, trashed, metadata, created_at, updated_at',
            )
            .eq('project_id', projectId)
            .eq('type', 'folder')
            .eq('trashed', false)
            .in('id', folderIds)
            .order('created_at', { ascending: false });

          sharedFolders = sharedFolderFiles || [];
        }

        // Use the current user's email (when available) to also match email-based shares
        const userEmailLower: string | null =
          userEmail && typeof userEmail === 'string'
            ? String(userEmail).toLowerCase()
            : null;

        // 2) Documents shared with or by the user via document_shares
        const { data: docShareRows } = await serviceClient
          .from('document_shares')
          .select('document_id, invited_by, user_id, email');

        const docIds = new Set<string>();
        (docShareRows || []).forEach((row: any) => {
          if (!row?.document_id) return;
          const rowEmailLower =
            row.email && typeof row.email === 'string'
              ? (row.email as string).toLowerCase()
              : null;
          // Show documents either shared with the user, shared by the user,
          // or invited to the user's email address.
          if (
            row.user_id === userId ||
            row.invited_by === userId ||
            (userEmailLower && rowEmailLower === userEmailLower)
          ) {
            docIds.add(row.document_id as string);
          }
        });

        let sharedDocs: any[] = [];
        if (docIds.size > 0) {
          const { data: sharedDocFiles } = await serviceClient
            .from('drive_files')
            .select(
              'id, project_id, name, type, mime_type, size, storage_path, uploaded_by, parent_id, starred, trashed, metadata, created_at, updated_at',
            )
            .eq('project_id', projectId)
            .eq('trashed', false)
            .in('id', Array.from(docIds));

          sharedDocs = (sharedDocFiles || []).map((file: any) => ({
            ...file,
            // Ensure docs are treated as files (no signed URL needed here)
            url: null,
          }));
        }

        const combined = [...sharedFolders, ...sharedDocs];
        if (combined.length === 0) {
          return { files: [] };
        }

        const filesMarkedShared = combined.map((file: any) => ({
          ...file,
          url: file.url ?? null,
          shared: true,
        }));

        // Apply overall limit after combining folders + docs
        const limited = filesMarkedShared.slice(0, safeLimit);
        const enriched = await this.enrichFilesWithUploaderNames(serviceClient, limited);
        return { files: enriched };
      }

      // When listing a specific folder, verify access (direct permission or inherited from ancestor)
      if (parentId) {
        const canAccess = await this.userHasInheritedFolderAccess(
          serviceClient,
          projectId,
          userId,
          parentId,
        );
        if (!canAccess) {
          return { files: [] };
        }
      }

      let query = serviceClient
        .from('drive_files')
        .select(
          'id, project_id, name, type, mime_type, size, storage_path, uploaded_by, parent_id, starred, trashed, metadata, created_at, updated_at',
        )
        .eq('project_id', projectId);

      if (trashedOnly) {
        query = query.eq('trashed', true).eq('uploaded_by', userId);
      } else if (allFilesOnly) {
        query = query.eq('type', 'file').eq('trashed', false).eq('uploaded_by', userId);
      } else if (starredOnly) {
        query = query.eq('starred', true).eq('type', 'file').eq('trashed', false).eq('uploaded_by', userId);
      } else if (searchQuery) {
        query = query
          .eq('trashed', false)
          .eq('uploaded_by', userId)
          .ilike('name', `%${searchQuery}%`);
      } else {
        if (parentId) {
          query = query.eq('parent_id', parentId).eq('trashed', false);
        } else {
          query = query.is('parent_id', null).eq('trashed', false).eq('uploaded_by', userId);
        }
      }

      const { data: files, error } = await query
        .order('created_at', { ascending: false })
        .limit(safeLimit);

      if (error) {
        return { files: [] };
      }

      const folderIds = (files || []).filter((f: any) => f.type === 'folder').map((f: any) => f.id);
      let sharedFolderIds = new Set<string>();
      if (folderIds.length > 0) {
        const { data: permRows } = await serviceClient
          .from('drive_folder_permissions')
          .select('folder_id')
          .eq('project_id', projectId)
          .in('folder_id', folderIds);
        sharedFolderIds = new Set((permRows || []).map((r: any) => r.folder_id).filter(Boolean));
      }

      const SIGNED_URL_EXPIRY = 86400; // 24 hours
      const filesWithUrls = await Promise.all(
        (files || []).map(async (file: any) => {
          const base = file.type === 'folder'
            ? { ...file, url: null, shared: sharedFolderIds.has(file.id) }
            : { ...file, url: null };
          if (file.type === 'folder' || !file.storage_path) {
            return base;
          }
          try {
            const url = await this.b2.getSignedDownloadUrl(
              B2_BUCKETS.DRIVE_FILES,
              file.storage_path,
              SIGNED_URL_EXPIRY,
            );
            return { ...base, url };
          } catch {
            return { ...base, url: null };
          }
        }),
      );

      const enriched = await this.enrichFilesWithUploaderNames(serviceClient, filesWithUrls);
      return { files: enriched };
    } catch {
      return { files: [] };
    }
  }

  /** Folder access via ownership, a permission row on the folder, or an ancestor row with inherit. */
  private async userHasInheritedFolderAccess(
    serviceClient: any,
    projectId: string,
    userId: string,
    folderId: string,
  ): Promise<boolean> {
    const { data: folderRow } = await serviceClient
      .from('drive_files')
      .select('id, uploaded_by')
      .eq('id', folderId)
      .eq('project_id', projectId)
      .eq('type', 'folder')
      .maybeSingle();

    if (!folderRow) return false;
    if (folderRow.uploaded_by === userId) return true;

    let currentId: string | null = folderId;
    while (currentId) {
      const { data: permRows } = await serviceClient
        .from('drive_folder_permissions')
        .select('id, inherit_to_children')
        .eq('folder_id', currentId)
        .eq('project_id', projectId)
        .or(`user_id.eq.${userId},user_id.is.null`)
        .limit(1);

      const permRow = permRows?.[0];
      if (permRow) {
        if (currentId === folderId) return true;
        if (permRow.inherit_to_children !== false) return true;
      }

      const { data: walk }: { data: { parent_id: string | null } | null } =
        await serviceClient
          .from('drive_files')
          .select('parent_id')
          .eq('id', currentId)
          .eq('project_id', projectId)
          .maybeSingle();

      const next: string | null | undefined = walk?.parent_id;
      currentId = typeof next === 'string' && next.length > 0 ? next : null;
    }

    return false;
  }

  /** Resolve uploaded_by to owner string and uploader object for display. */
  private async enrichFilesWithUploaderNames(
    serviceClient: any,
    files: any[],
  ): Promise<any[]> {
    type UserRow = { id: string; full_name?: string | null; email?: string | null };
    const uploaderIds = [...new Set(
      (files || []).map((f: any) => f.uploaded_by).filter(Boolean),
    )] as string[];
    if (uploaderIds.length === 0) {
      return (files || []).map((f: any) => ({
        ...f,
        owner: null,
        uploader: undefined,
      }));
    }
    const { data: users } = await serviceClient
      .from('users')
      .select('id, full_name, email')
      .in('id', uploaderIds);
    const userMap = new Map<string, UserRow>(
      (users || []).map((u: UserRow) => [u.id, u]),
    );
    const displayName = (u: UserRow) =>
      (u?.full_name as string) || (u?.email as string)?.split('@')[0] || null;
    return (files || []).map((file: any) => {
      const u: UserRow | undefined = file.uploaded_by
        ? userMap.get(file.uploaded_by)
        : undefined;
      const name = u ? displayName(u) : null;
      return {
        ...file,
        owner: name ?? undefined,
        uploader: u
          ? { full_name: u.full_name ?? undefined, email: u.email ?? undefined }
          : undefined,
      };
    });
  }


  /** List non-trashed folders for the project (id, name, parent_id). */
  async getFolders(
    projectId: string,
    userId: string,
    accessToken?: string,
  ) {
    // Use service client so RLS does not block valid project members (e.g. invited users).
    const serviceClient = this.supabase.getServiceClient();
    const [{ data: membership }, { data: project, error: projectError }] =
      await Promise.all([
        serviceClient
          .from('project_members')
          .select('id')
          .eq('project_id', projectId)
          .eq('user_id', userId)
          .maybeSingle(),
        serviceClient.from('projects').select('user_id').eq('id', projectId).single(),
      ]);

    if (projectError || !project) {
      throw new NotFoundException('Project not found');
    }

    const isOwner = project.user_id === userId;
    const isMember = !!membership;
    if (!isOwner && !isMember) {
      throw new BadRequestException('Not a project member');
    }

    // Only return folders the user can access: own + shared with them
    const { data: permRows } = await serviceClient
      .from('drive_folder_permissions')
      .select('folder_id')
      .eq('project_id', projectId)
      .or(`user_id.eq.${userId},user_id.is.null`);
    const sharedFolderIds = [...new Set((permRows || []).map((r: any) => r.folder_id).filter(Boolean))];

    const [ownResult, sharedResult] = await Promise.all([
      serviceClient
        .from('drive_files')
        .select('id, name, parent_id')
        .eq('project_id', projectId)
        .eq('type', 'folder')
        .eq('trashed', false)
        .eq('uploaded_by', userId)
        .order('name', { ascending: true }),
      sharedFolderIds.length > 0
        ? serviceClient
            .from('drive_files')
            .select('id, name, parent_id')
            .eq('project_id', projectId)
            .eq('type', 'folder')
            .eq('trashed', false)
            .in('id', sharedFolderIds)
            .order('name', { ascending: true })
        : { data: [] as any[] },
    ]);

    const own = ownResult.data ?? [];
    const shared = sharedResult.data ?? [];
    const seen = new Set<string>();
    const merged: { id: string; name: string; parent_id: string | null }[] = [];
    for (const f of [...own, ...shared]) {
      if (seen.has(f.id)) continue;
      seen.add(f.id);
      merged.push(f);
    }
    merged.sort((a, b) => a.name.localeCompare(b.name));

    return { folders: merged };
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
    // Allow both native Backblaze endpoints and S3-compatible endpoints
    // (e.g. amazonaws.com) similar to VideosController handling.
    if (!host.includes('backblazeb2.com') && !host.includes('amazonaws.com')) {
      throw new BadRequestException('Origin not allowed');
    }

    const pathParts = parsed.pathname.replace(/^\//, '').split('/').filter(Boolean);
    // Support both "/bucket/key" and "/file/bucket/key" URL styles.
    let key: string;
    if (pathParts[0] === 'file' && pathParts[1] === B2_BUCKETS.CHAT_ATTACHMENTS && pathParts.length >= 3) {
      key = pathParts.slice(2).join('/');
    } else if (pathParts[0] === B2_BUCKETS.CHAT_ATTACHMENTS && pathParts.length >= 2) {
      key = pathParts.slice(1).join('/');
    } else {
      throw new BadRequestException('Invalid attachment path');
    }

    // Use service client so RLS does not block valid project members (e.g. invited users).
    const serviceClient = this.supabase.getServiceClient();
    const [{ data: membership }, { data: project, error: projectError }] =
      await Promise.all([
        serviceClient
          .from('project_members')
          .select('id')
          .eq('project_id', projectId)
          .eq('user_id', userId)
          .maybeSingle(),
        serviceClient.from('projects').select('user_id').eq('id', projectId).single(),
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

  async getFile(
    projectId: string,
    fileId: string,
    userId: string,
    accessToken?: string,
  ) {
    const serviceClient = this.supabase.getServiceClient();

    const { data: file, error } = await serviceClient
      .from('drive_files')
      .select('*')
      .eq('id', fileId)
      .eq('project_id', projectId)
      .single();

    if (error || !file) {
      throw new NotFoundException('File not found');
    }

    /**
     * Access control for a single file:
     * - Always allow the uploader (owner)
     * - Otherwise, allow when:
     *   - The document is shared with / by the user via `document_shares`
     *   - OR the user has access to the parent folder via `drive_folder_permissions`
     *
     * This mirrors the logic used when listing "Shared" items in `getFiles`,
     * so that a user who sees a shared doc in the Drive UI can also open it.
     */
    const isOwner = file.uploaded_by === userId;
    let hasAccess = isOwner;

    if (!hasAccess) {
      // Resolve current user's email for email-based shares
      let userEmailLower: string | null = null;
      const { data: userRow } = await serviceClient
        .from('users')
        .select('email')
        .eq('id', userId)
        .maybeSingle();
      if (userRow?.email && typeof userRow.email === 'string') {
        userEmailLower = (userRow.email as string).toLowerCase();
      }

      // Check if document is shared with or by the user
      const { data: docShares } = await serviceClient
        .from('document_shares')
        .select('user_id, invited_by, email')
        .eq('document_id', fileId);

      if (docShares && docShares.length > 0) {
        hasAccess = docShares.some((row: any) => {
          const rowEmailLower =
            row.email && typeof row.email === 'string'
              ? (row.email as string).toLowerCase()
              : null;
          return (
            row.user_id === userId ||
            row.invited_by === userId ||
            (userEmailLower && rowEmailLower === userEmailLower)
          );
        });
      }
    }

    // If not owner and not shared with/by the user, fall back to folder permissions
    if (!hasAccess) {
      const parentId = file.parent_id ?? null;
      if (!parentId) {
        throw new NotFoundException('File not found');
      }
      const { data: permRow } = await serviceClient
        .from('drive_folder_permissions')
        .select('id')
        .eq('folder_id', parentId)
        .eq('project_id', projectId)
        .or(`user_id.eq.${userId},user_id.is.null`)
        .limit(1)
        .maybeSingle();
      if (!permRow) {
        throw new NotFoundException('File not found');
      }
    }

    let url: string | null = null;
    if (file.type === 'file' && file.storage_path) {
      try {
        url = await this.b2.getSignedDownloadUrl(
          B2_BUCKETS.DRIVE_FILES,
          file.storage_path,
          86400,
        );
      } catch {
        // leave url null on error
      }
    }

    // Rewrite B2 document-image URLs to signed URLs so img tags load (bucket is private)
    const documentContent = await this.rewriteDocumentImageUrlsToSigned(
      file.document_content,
      fileId,
    );

    return { file: { ...file, url, document_content: documentContent } };
  }

  private static readonly B2_DOCUMENT_IMAGES_BUCKET = 'kloudboard-document-images';
  private static readonly SIGNED_URL_EXPIRY_SEC = 604800; // 7 days

  private async rewriteDocumentImageUrlsToSigned(
    content: any,
    documentId: string,
  ): Promise<any> {
    if (!content || !documentId) return content;

    // Tabbed format: { version: 2, tabs: [...], activeTabId }
    if (content.version === 2 && Array.isArray(content.tabs)) {
      const tabs = await Promise.all(
        content.tabs.map(async (tab: any) => {
          const rewrittenContent = await this.rewriteDocumentImageUrlsToSigned(
            tab.content,
            documentId,
          );
          const children = Array.isArray(tab.children)
            ? await Promise.all(
                tab.children.map(async (child: any) => ({
                  ...child,
                  content: await this.rewriteDocumentImageUrlsToSigned(child.content, documentId),
                })),
              )
            : tab.children;
          return {
            ...tab,
            content: rewrittenContent,
            children: children ?? tab.children,
          };
        }),
      );
      return { ...content, tabs };
    }

    // TipTap/ProseMirror node: image or doc with content array
    if (content.type === 'image' && content.attrs?.src) {
      const src = content.attrs.src as string;
      if (
        src.includes('backblazeb2.com') &&
        src.includes(`${DriveService.B2_DOCUMENT_IMAGES_BUCKET}/`)
      ) {
        const keyMatch = src.split(`${DriveService.B2_DOCUMENT_IMAGES_BUCKET}/`)[1];
        if (keyMatch) {
          const key = decodeURIComponent(keyMatch.split('?')[0].replace(/\/$/, ''));
          try {
            const signed = await this.b2.getSignedDownloadUrl(
              B2_BUCKETS.DOCUMENT_IMAGES,
              key,
              DriveService.SIGNED_URL_EXPIRY_SEC,
            );
            return { ...content, attrs: { ...content.attrs, src: signed } };
          } catch {
            return content;
          }
        }
      }
    }

    if (Array.isArray(content.content)) {
      const rewritten = await Promise.all(
        content.content.map((node: any) =>
          this.rewriteDocumentImageUrlsToSigned(node, documentId),
        ),
      );
      return { ...content, content: rewritten };
    }

    return content;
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
      // Use service client so RLS does not block valid project members (e.g. invited users).
      const serviceClient = this.supabase.getServiceClient();
      const [{ data: membership }, { data: project, error: projectError }] =
        await Promise.all([
          serviceClient
            .from('project_members')
            .select('id')
            .eq('project_id', projectId)
            .eq('user_id', userId)
            .maybeSingle(),
          serviceClient.from('projects').select('user_id').eq('id', projectId).single(),
        ]);

      if (projectError || !project) {
        return { error: 'Project not found' };
      }

      const isOwner = project.user_id === userId;
      const isMember = !!membership;
      if (!isOwner && !isMember) {
        return { error: 'Not a project member' };
      }

      const { data, error } = await serviceClient
        .from('drive_files')
        .insert({
          project_id: projectId,
          parent_id: parentId,
          name,
          type: 'folder',
          mime_type: 'folder',
          size: 0,
          storage_path: '',
          uploaded_by: userId,
          trashed: false,
        })
        .select()
        .single();

      if (error) {
        return { error: error.message };
      }

      return data;
    } catch (error: any) {
      return { error: error?.message || 'Failed to create folder' };
    }
  }

  async createDocument(
    projectId: string,
    body: CreateDocumentDto,
    userId: string,
    accessToken?: string,
  ) {
    const name = (body.name || '').trim() || 'Untitled document';
    const parentId =
      body.parentId != null && String(body.parentId).trim()
        ? String(body.parentId).trim()
        : null;

    try {
      // Use service client so RLS does not block valid project members (e.g. invited users).
      const serviceClient = this.supabase.getServiceClient();
      const [{ data: membership }, { data: project, error: projectError }] =
        await Promise.all([
          serviceClient
            .from('project_members')
            .select('id')
            .eq('project_id', projectId)
            .eq('user_id', userId)
            .maybeSingle(),
          serviceClient.from('projects').select('user_id').eq('id', projectId).single(),
        ]);

      if (projectError || !project) {
        throw new NotFoundException('Project not found');
      }

      const isOwner = project.user_id === userId;
      const isMember = !!membership;
      if (!isOwner && !isMember) {
        throw new BadRequestException('Not a project member');
      }

      const { data, error } = await serviceClient
        .from('drive_files')
        .insert({
          project_id: projectId,
          parent_id: parentId,
          name,
          type: 'doc',
          mime_type: 'application/kloudboard.document',
          size: 0,
          storage_path: '',
          uploaded_by: userId,
          trashed: false,
        })
        .select()
        .single();

      if (error) {
        throw new BadRequestException(error.message);
      }

      return data;
    } catch (error: any) {
      if (error instanceof NotFoundException || error instanceof BadRequestException) {
        throw error;
      }
      throw new BadRequestException(error?.message || 'Failed to create document');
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

    const ONE_GB = 1024 * 1024 * 1024;
    const DEFAULT_MAX_FILE_SIZE_BYTES = ONE_GB;
    const rawLimit =
      process.env.DRIVE_MAX_FILE_SIZE_BYTES ||
      process.env.NEXT_PUBLIC_DRIVE_MAX_FILE_SIZE_BYTES;
    const parsedLimit = rawLimit ? Number(rawLimit) : NaN;
    const maxFileSizeBytes =
      Number.isFinite(parsedLimit) && parsedLimit > 0
        ? Math.min(parsedLimit, 5 * ONE_GB)
        : DEFAULT_MAX_FILE_SIZE_BYTES;

    if (file.size > maxFileSizeBytes) {
      throw new BadRequestException(
        `File too large. Maximum size is ${Math.floor(
          maxFileSizeBytes / (1024 * 1024),
        )}MB.`,
      );
    }

    // Use service client so RLS does not block valid project members (e.g. invited users).
    const serviceClient = this.supabase.getServiceClient();
    const [{ data: membership }, { data: project, error: projectError }] =
      await Promise.all([
        serviceClient
          .from('project_members')
          .select('id')
          .eq('project_id', projectId)
          .eq('user_id', userId)
          .maybeSingle(),
        serviceClient.from('projects').select('user_id').eq('id', projectId).single(),
      ]);

    if (projectError || !project) {
      throw new NotFoundException('Project not found');
    }

    const isOwner = project.user_id === userId;
    const isMember = !!membership;
    if (!isOwner && !isMember) {
      throw new BadRequestException('Not a project member');
    }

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
    body: { name?: string; starred?: boolean; document_content?: any; parent_id?: string | null },
    userId: string,
    accessToken?: string,
  ) {
    const authClient = accessToken
      ? await this.supabase.getAuthenticatedClient(accessToken)
      : this.supabase.getClient();

    const updateData: any = {};
    if (body.name !== undefined) {
      updateData.name = body.name;
    }
    if (body.starred !== undefined) {
      updateData.starred = body.starred;
    }
    if (body.document_content !== undefined) {
      updateData.document_content = body.document_content;
    }
    if (body.parent_id !== undefined) {
      updateData.parent_id = body.parent_id;
    }
    updateData.updated_at = new Date().toISOString();

    // Verify user has access to the project and file exists
    const { data: existing } = await authClient
      .from('drive_files')
      .select('id')
      .eq('id', fileId)
      .eq('project_id', projectId)
      .maybeSingle();
    if (!existing) {
      throw new NotFoundException('File not found');
    }

    // Use service client for update so document_content save is reliable (avoids RLS/fetch issues)
    const serviceClient = this.supabase.getServiceClient();
    const { data, error } = await serviceClient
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

    // Soft delete: move to trash instead of permanently removing
    const { error } = await supabase
      .from('drive_files')
      .update({ trashed: true, updated_at: new Date().toISOString() })
      .eq('id', fileId)
      .eq('project_id', projectId);

    if (error) {
      throw new Error(`Failed to delete file: ${error.message}`);
    }

    return { success: true };
  }

  /**
   * Permanently delete all trashed items for a project that belong to the user.
   * This is used by the "Empty Trash" action in the Drive UI.
   */
  async emptyTrash(
    projectId: string,
    userId: string,
  ) {
    const serviceClient = this.supabase.getServiceClient();

    // Fetch all trashed items for this user in the project
    const { data: trashedFiles, error: listError } = await serviceClient
      .from('drive_files')
      .select('id, type, storage_path')
      .eq('project_id', projectId)
      .eq('uploaded_by', userId)
      .eq('trashed', true);

    if (listError) {
      throw new Error(listError.message || 'Failed to list trashed files');
    }

    const files = trashedFiles || [];

    // Best-effort cleanup of underlying storage for file objects
    await Promise.all(
      files.map(async (file: any) => {
        if (file.type !== 'folder' && file.storage_path) {
          try {
            await this.b2.deleteFile(B2_BUCKETS.DRIVE_FILES, file.storage_path);
          } catch {
            // Ignore storage deletion errors; DB delete will still proceed
          }
        }
      }),
    );

    if (files.length === 0) {
      return { success: true, deletedCount: 0 };
    }

    const idsToDelete = files.map((f: any) => f.id);
    const { error: deleteError } = await serviceClient
      .from('drive_files')
      .delete()
      .eq('project_id', projectId)
      .eq('uploaded_by', userId)
      .eq('trashed', true)
      .in('id', idsToDelete);

    if (deleteError) {
      throw new Error(deleteError.message || 'Failed to empty trash');
    }

    return { success: true, deletedCount: idsToDelete.length };
  }


  /** Get folder permissions. */
  async getFolderPermissions(
    projectId: string,
    folderId: string,
    userId: string,
    accessToken?: string,
  ) {
    // Use service client so RLS does not block valid project members (e.g. invited users).
    const serviceClient = this.supabase.getServiceClient();
    const [{ data: membership }, { data: project, error: projectError }, { data: folder, error: folderError }] =
      await Promise.all([
        serviceClient
          .from('project_members')
          .select('id')
          .eq('project_id', projectId)
          .eq('user_id', userId)
          .maybeSingle(),
        serviceClient.from('projects').select('user_id').eq('id', projectId).single(),
        serviceClient
          .from('drive_files')
          .select('id')
          .eq('id', folderId)
          .eq('project_id', projectId)
          .eq('type', 'folder')
          .single(),
      ]);

    if (projectError || !project) {
      throw new NotFoundException('Project not found');
    }
    if (folderError || !folder) {
      throw new NotFoundException('Folder not found');
    }

    const isOwner = project.user_id === userId;
    const isMember = !!membership;
    if (!isOwner && !isMember) {
      throw new BadRequestException('Not a project member');
    }

    const { data: rows, error } = await serviceClient
      .from('drive_folder_permissions')
      .select('*')
      .eq('folder_id', folderId)
      .eq('project_id', projectId);

    if (error) {
      return { permissions: [] };
    }

    const permIds = (rows || []).filter((r: any) => r.user_id).map((r: any) => r.user_id);
    let userMap = new Map<string, any>();
    if (permIds.length > 0) {
      const { data: users } = await serviceClient
        .from('users')
        .select('id, email, full_name, avatar_url')
        .in('id', permIds);
      userMap = new Map((users || []).map((u: any) => [u.id, u]));
    }

    const permissions = (rows || []).map((r: any) => ({
      id: r.id,
      folder_id: r.folder_id,
      user_id: r.user_id,
      permission_level: r.permission_level,
      inherit_to_children: r.inherit_to_children,
      user: r.user_id ? {
        user_id: r.user_id,
        full_name: userMap.get(r.user_id)?.full_name ?? null,
        email: userMap.get(r.user_id)?.email ?? null,
        avatar_url: userMap.get(r.user_id)?.avatar_url ?? null,
      } : undefined,
    }));

    return { permissions };
  }


  /** Add or update folder permission. */
  async addOrUpdateFolderPermission(
    projectId: string,
    folderId: string,
    userId: string,
    body: { user_id?: string | null; permission_level: string; inherit_to_children?: boolean },
    accessToken?: string,
  ) {
    // Use service client so RLS does not block valid project members (e.g. invited users).
    const serviceClient = this.supabase.getServiceClient();
    const [{ data: membership }, { data: project, error: projectError }, { data: folder, error: folderError }] =
      await Promise.all([
        serviceClient
          .from('project_members')
          .select('id, role, role_tier')
          .eq('project_id', projectId)
          .eq('user_id', userId)
          .maybeSingle(),
        serviceClient.from('projects').select('user_id').eq('id', projectId).single(),
        serviceClient
          .from('drive_files')
          .select('id')
          .eq('id', folderId)
          .eq('project_id', projectId)
          .eq('type', 'folder')
          .single(),
      ]);

    if (projectError || !project) {
      throw new NotFoundException('Project not found');
    }
    if (folderError || !folder) {
      throw new NotFoundException('Folder not found');
    }

    const isOwner = project.user_id === userId;
    const isAdmin = membership?.role_tier === 'owner' || membership?.role_tier === 'member';
    if (!isOwner && (!membership || !isAdmin)) {
      throw new BadRequestException('Only project owners and members can manage folder permissions');
    }

    const permLevel = (body.permission_level || 'view') as string;
    const validLevels = ['view', 'edit', 'upload', 'delete', 'manage'];
    if (!validLevels.includes(permLevel)) {
      throw new BadRequestException('Invalid permission_level');
    }

    const targetUserId = body.user_id === '' || body.user_id === undefined ? null : body.user_id;
    const inheritToChildren = body.inherit_to_children ?? true;

    let existingQuery = serviceClient
      .from('drive_folder_permissions')
      .select('id')
      .eq('folder_id', folderId)
      .eq('project_id', projectId);
    existingQuery =
      targetUserId === null
        ? existingQuery.is('user_id', null)
        : existingQuery.eq('user_id', targetUserId);

    const { data: existing } = await existingQuery.maybeSingle();

    if (existing) {
      const { error } = await serviceClient
        .from('drive_folder_permissions')
        .update({
          permission_level: permLevel,
          inherit_to_children: inheritToChildren,
        })
        .eq('id', existing.id);
      if (error) throw new Error(error.message);
      return { success: true };
    }

    const { error: insertError } = await serviceClient
      .from('drive_folder_permissions')
      .insert({
        folder_id: folderId,
        project_id: projectId,
        user_id: targetUserId,
        permission_level: permLevel,
        inherit_to_children: inheritToChildren,
      });

    if (insertError) throw new Error(insertError.message);
    return { success: true };
  }


  /** Remove folder permission. */
  async removeFolderPermission(
    projectId: string,
    folderId: string,
    permissionId: string,
    userId: string,
    accessToken?: string,
  ) {
    // Use service client so RLS does not block valid project members (e.g. invited users).
    const serviceClient = this.supabase.getServiceClient();
    const [{ data: membership }, { data: project, error: projectError }] =
      await Promise.all([
        serviceClient
          .from('project_members')
          .select('id, role, role_tier')
          .eq('project_id', projectId)
          .eq('user_id', userId)
          .maybeSingle(),
        serviceClient.from('projects').select('user_id').eq('id', projectId).single(),
      ]);

    if (projectError || !project) {
      throw new NotFoundException('Project not found');
    }

    const isOwner = project.user_id === userId;
    const isAdmin = membership?.role_tier === 'owner' || membership?.role_tier === 'member';
    if (!isOwner && (!membership || !isAdmin)) {
      throw new BadRequestException('Only project owners and members can manage folder permissions');
    }

    const { error } = await serviceClient
      .from('drive_folder_permissions')
      .delete()
      .eq('id', permissionId)
      .eq('folder_id', folderId)
      .eq('project_id', projectId);

    if (error) throw new Error(error.message);
    return { success: true };
  }
}
