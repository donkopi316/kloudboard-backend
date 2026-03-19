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
} from "@nestjs/common";
import { SupabaseService } from "../supabase/supabase.service";

type GuestIdentity = {
  name: string;
  email: string;
};

@Controller("api/projects/:projectId/drive/files/:fileId/reviews/guest")
export class DriveFileReviewsGuestController {
  private readonly logger = new Logger(DriveFileReviewsGuestController.name);

  constructor(private readonly supabaseService: SupabaseService) {}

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
    }
  ) {
    await this.validateShareToken(projectId, fileId, xReviewShareToken);

    const guest = body.guest;
    const content = typeof body.content === "string" ? body.content.trim() : "";
    if (!guest?.email || !guest?.name) {
      throw new HttpException("Guest identity is required", HttpStatus.BAD_REQUEST);
    }
    if (!content) {
      throw new HttpException("Content is required", HttpStatus.BAD_REQUEST);
    }

    const email = guest.email.trim().toLowerCase();
    const fullName = guest.name.trim();
    if (!email.includes("@")) {
      throw new HttpException("Guest email is invalid", HttpStatus.BAD_REQUEST);
    }

    const service = this.supabaseService.getServiceClient();

    // Store guest name/email on the review row; do not insert into public.users
    // (it is tied to auth.users, so guest commenters cannot have a row there).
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

