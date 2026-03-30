import {
  Controller,
  Get,
  Post,
  Param,
  Body,
  Headers,
  HttpException,
  HttpStatus,
  Logger,
  UseInterceptors,
  UploadedFile,
  Request,
  BadRequestException,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import * as multer from "multer";
import { SupabaseService } from "../supabase/supabase.service";
import { B2Service } from "../storage/b2.service";
import { getMaxUploadBytes } from "../common/upload-limits";
import {
  fileExtensionForAudioMime,
  normalizeReviewVoiceMimeType,
  parseOptionalVoiceDurationSec,
  uploadReviewVoiceToB2,
} from "../common/review-voice-upload";

type GuestIdentity = {
  name: string;
  email: string;
};

@Controller("api/projects/:projectId/drive/files/:fileId/reviews/guest")
export class DriveFileReviewsGuestController {
  private readonly logger = new Logger(DriveFileReviewsGuestController.name);

  constructor(
    private readonly supabaseService: SupabaseService,
    private readonly b2Service: B2Service,
  ) {}

  private async validateShareToken(
    projectId: string,
    fileId: string,
    shareToken?: string
  ) {
    if (!shareToken) {
      throw new HttpException("Missing share token", HttpStatus.FORBIDDEN);
    }

    const service = this.supabaseService.getServiceClient();
    const { data: file, error } = await service
      .from("drive_files")
      .select("id, project_id, share_token")
      .eq("id", fileId)
      .eq("project_id", projectId)
      .eq("share_token", shareToken)
      .maybeSingle();

    if (error || !file) {
      throw new HttpException("Invalid share token", HttpStatus.FORBIDDEN);
    }

    return file;
  }

  @Get()
  async getGuestReviews(
    @Param("projectId") projectId: string,
    @Param("fileId") fileId: string,
    @Headers("x-review-share-token") xReviewShareToken: string | undefined
  ) {
    await this.validateShareToken(projectId, fileId, xReviewShareToken);

    const service = this.supabaseService.getServiceClient();
    const { data: reviews, error } = await service
      .from("file_reviews")
      .select("*")
      .eq("file_id", fileId)
      .order("created_at", { ascending: false });

    if (error) {
      this.logger.warn("Failed to fetch guest reviews", error);
      return { reviews: [] };
    }

    const safeReviews = (reviews || []) as Array<Record<string, any>>;
    if (safeReviews.length === 0) {
      return { reviews: [] };
    }

    // Attach reviewer metadata: use guest_name/guest_email when set (guest-only rows),
    // otherwise look up public.users (RLS blocks this for unauthenticated clients).
    const userIds = [
      ...new Set(
        safeReviews
          .map((r) => r.user_id)
          .filter((id): id is string => typeof id === "string" && id.length > 0)
      ),
    ];

    let userMap = new Map<string, { id: string; full_name?: string | null; email?: string | null; avatar_url?: string | null }>();
    if (userIds.length > 0) {
      const { data: users } = await service
        .from("users")
        .select("id, full_name, email, avatar_url")
        .in("id", userIds);
      userMap = new Map(
        (users || []).map((u: any) => [String(u.id), u] as const)
      );
    }

    const enriched = safeReviews.map((r) => {
      const guestName = r.guest_name as string | undefined;
      const guestEmail = r.guest_email as string | undefined;
      if (guestName != null || guestEmail != null) {
        return {
          ...r,
          reviewer: {
            user_id: (r.user_id as string) ?? "",
            full_name: guestName ?? null,
            email: guestEmail ?? null,
            avatar_url: null,
          },
        };
      }
      const uid = r.user_id as string | undefined;
      const u = uid ? userMap.get(uid) : undefined;
      return {
        ...r,
        reviewer: u
          ? {
              user_id: uid || u.id,
              full_name: u.full_name ?? null,
              email: u.email ?? null,
              avatar_url: u.avatar_url ?? null,
            }
          : undefined,
      };
    });

    return { reviews: enriched };
  }

  @Post("voice")
  @UseInterceptors(
    FileInterceptor("file", {
      storage: multer.memoryStorage(),
      limits: { fileSize: getMaxUploadBytes() },
    }),
  )
  async uploadGuestReviewVoice(
    @Param("projectId") projectId: string,
    @Param("fileId") fileId: string,
    @Headers("x-review-share-token") xReviewShareToken: string | undefined,
    @Request() req: any,
    @UploadedFile() file: Express.Multer.File,
  ) {
    await this.validateShareToken(projectId, fileId, xReviewShareToken);
    if (!file?.buffer || !Buffer.isBuffer(file.buffer)) {
      throw new BadRequestException("No file provided");
    }
    const mime = file.mimetype || "application/octet-stream";
    const normalized = normalizeReviewVoiceMimeType(mime);
    const ext = fileExtensionForAudioMime(normalized);
    const key = `file-review-voice/${projectId}/${fileId}/guest/${Date.now()}.${ext}`;
    const uploaded = await uploadReviewVoiceToB2({
      b2: this.b2Service,
      buffer: file.buffer,
      mimeType: mime,
      storageKey: key,
    });
    const duration = parseOptionalVoiceDurationSec(req.body as Record<string, unknown>);
    return {
      voice_note_url: uploaded.voice_note_url,
      voice_note_mime_type: uploaded.voice_note_mime_type,
      ...(duration != null ? { voice_note_duration_sec: duration } : {}),
    };
  }

  @Post()
  async createGuestReview(
    @Param("projectId") projectId: string,
    @Param("fileId") fileId: string,
    @Headers("x-review-share-token") xReviewShareToken: string | undefined,
    @Body()
    body: {
      guest?: GuestIdentity;
      content?: string;
      parent_id?: string;
      timestamp_seconds?: number | null;
      position_x?: number | null;
      position_y?: number | null;
      marker_width?: number | null;
      marker_height?: number | null;
      annotations?: unknown;
      voice_note_url?: string;
      voice_note_mime_type?: string;
      voice_note_duration_sec?: number | null;
    }
  ) {
    await this.validateShareToken(projectId, fileId, xReviewShareToken);

    const guest = body.guest;
    const content = typeof body.content === "string" ? body.content.trim() : "";
    const voiceUrl = typeof body.voice_note_url === "string" ? body.voice_note_url.trim() : "";
    const hasVoice = voiceUrl.length > 0;
    if (!guest?.email || !guest?.name) {
      throw new HttpException("Guest identity is required", HttpStatus.BAD_REQUEST);
    }
    if (!content && !hasVoice) {
      throw new HttpException("Content or voice note is required", HttpStatus.BAD_REQUEST);
    }

    const email = guest.email.trim().toLowerCase();
    const fullName = guest.name.trim();
    if (!email.includes("@")) {
      throw new HttpException("Guest email is invalid", HttpStatus.BAD_REQUEST);
    }

    const service = this.supabaseService.getServiceClient();

    // Store guest name/email on the review row; do not insert into public.users
    // (it is tied to auth.users, so guest commenters cannot have a row there).
    let voiceMime: string | null = null;
    if (hasVoice) {
      const rawMime =
        typeof body.voice_note_mime_type === "string" ? body.voice_note_mime_type.trim() : "";
      try {
        voiceMime = rawMime ? normalizeReviewVoiceMimeType(rawMime) : null;
      } catch {
        voiceMime = null;
      }
    }
    let voiceDur: number | null = null;
    if (body.voice_note_duration_sec != null && typeof body.voice_note_duration_sec === "number") {
      const n = body.voice_note_duration_sec;
      if (Number.isFinite(n) && n >= 0 && n <= 4 * 3600) {
        voiceDur = Math.round(n * 1000) / 1000;
      }
    }

    const insertPayload: Record<string, unknown> = {
      file_id: fileId,
      user_id: null,
      guest_name: fullName,
      guest_email: email,
      content,
      parent_id: body.parent_id || null,
      timestamp_seconds: body.timestamp_seconds ?? null,
      position_x: body.position_x ?? null,
      position_y: body.position_y ?? null,
      marker_width: body.marker_width ?? null,
      marker_height: body.marker_height ?? null,
      annotations: body.annotations || null,
      resolved: false,
      voice_note_url: hasVoice ? voiceUrl : null,
      voice_note_mime_type: hasVoice ? voiceMime : null,
      voice_note_duration_sec: hasVoice ? voiceDur : null,
    };

    const { data: review, error } = await service
      .from("file_reviews")
      .insert(insertPayload)
      .select()
      .single();

    if (error) {
      const errDetail =
        typeof error.details === "string" ? error.details : JSON.stringify(error);
      this.logger.error(
        `Failed to create guest file review: ${error.message}`,
        errDetail
      );
      throw new HttpException(
        error.message || "Failed to create review",
        HttpStatus.INTERNAL_SERVER_ERROR,
        { cause: error }
      );
    }

    const enrichedReview = {
      ...review,
      reviewer: {
        user_id: (review as any)?.user_id ?? "",
        full_name: fullName,
        email,
        avatar_url: null,
      },
    };

    return { review: enrichedReview };
  }
}

