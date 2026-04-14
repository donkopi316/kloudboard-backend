import {
  Controller,
  Get,
  Put,
  Patch,
  Post,
  Delete,
  Body,
  Query,
  UseGuards,
  Request,
  Param,
  HttpException,
  HttpStatus,
  Header,
  Logger,
} from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { ProjectsService } from './projects.service';
import { UpdateProjectDto } from './dto/update-project.dto';
import { AddTeamMemberDto } from './dto/add-team-member.dto';
import { UpdateMemberRoleDto } from './dto/update-member-role.dto';
import { InviteTeamMemberDto } from './dto/invite-team-member.dto';
import { UpdateTeamMemberDto } from './dto/update-team-member.dto';
import { extractAccessToken } from '../common/utils/request.util';
import { EconomyService } from '../economy/economy.service';
import { MeetingsService } from '../meetings/meetings.service';
import { EventsService } from '../events/events.service';
import { GoogleTasksService } from '../meetings/google-tasks.service';

@Controller('api/projects')
@UseGuards(SupabaseAuthGuard)
export class ProjectsController {
  private readonly logger = new Logger(ProjectsController.name);

  constructor(
    private projectsService: ProjectsService,
    private economyService: EconomyService,
    private meetingsService: MeetingsService,
    private eventsService: EventsService,
    private googleTasksService: GoogleTasksService,
  ) { }

  @Get(':projectId/videos/completed')
  @Header('Cache-Control', 'no-store, no-cache, must-revalidate')
  async getCompletedVideos(
    @Param('projectId') projectId: string,
    @Query('userId') userId: string,
    @Request() req: any,
  ) {
    try {
      if (!req.user || !req.user.userId) {
        throw new HttpException(
          'User not authenticated',
          HttpStatus.UNAUTHORIZED,
        );
      }

      const accessToken = extractAccessToken(req);
      const targetUserId = userId || req.user.userId;
      const isOwnRequest = targetUserId === req.user.userId;

      const result = await this.projectsService.getCompletedVideos(
        projectId,
        targetUserId,
        accessToken || undefined,
        isOwnRequest,
      );
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      throw new HttpException(
        message || 'Failed to fetch completed videos',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Get()
  async getProjects(@Request() req: any) {
    try {
      if (!req.user || !req.user.userId) {
        throw new HttpException(
          'User not authenticated',
          HttpStatus.UNAUTHORIZED,
        );
      }

      const accessToken = extractAccessToken(req);
      if (!accessToken) {
        throw new HttpException(
          'No access token provided',
          HttpStatus.UNAUTHORIZED,
        );
      }

      return await this.projectsService.getProjects(req.user.userId, accessToken);
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      const status = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(
        message || 'Failed to fetch projects',
        status,
      );
    }
  }

  @Get(':projectId/videos')
  async getVideos(
    @Param('projectId') projectId: string,
    @Request() req: any,
    @Query('board_id') boardId?: string,
  ) {
    const start = Date.now();
    const url = req.url || req.path || '';
    if (url.includes('/videos/completed')) {
      throw new HttpException('Route not found', HttpStatus.NOT_FOUND);
    }
    try {
      if (!req.user || !req.user.userId) {
        throw new HttpException(
          'User not authenticated',
          HttpStatus.UNAUTHORIZED,
        );
      }

      const accessToken = extractAccessToken(req);
      const result = await this.projectsService.getVideos(
        projectId,
        req.user.userId,
        accessToken || undefined,
        boardId,
      );
      const duration = Date.now() - start;
      this.logger.log(`[getVideos] projectId=${projectId} durationMs=${duration}`);
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      const duration = Date.now() - start;
      this.logger.error(`[getVideos] projectId=${projectId} failed after ${duration}ms: ${message}`);
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      throw new HttpException(
        message || 'Failed to fetch videos',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Get(':projectId/calendar/summary')
  async getCalendarSummary(
    @Param('projectId') projectId: string,
    @Request() req: any,
    @Query('videos') videosFlag?: string,
    @Query('meetings') meetingsFlag?: string,
    @Query('events') eventsFlag?: string,
    @Query('expenses') expensesFlag?: string,
    @Query('from') fromDate?: string,
    @Query('to') toDate?: string,
  ) {
    const start = Date.now();
    const toBool = (value?: string) =>
      value !== '0' && value !== 'false';

    const includeVideos = toBool(videosFlag);
    const includeMeetings = toBool(meetingsFlag);
    const includeEvents = toBool(eventsFlag);
    const includeExpenses = toBool(expensesFlag);

    if (!req.user?.userId) {
      throw new HttpException('User not authenticated', HttpStatus.UNAUTHORIZED);
    }

    const userId = req.user.userId as string;
    const accessToken = extractAccessToken(req) || undefined;

    try {
      await this.projectsService.ensureProjectAccess(projectId, userId, accessToken);

      const promises: Array<Promise<any>> = [];

      promises.push(
        includeVideos
          ? this.projectsService.getVideosForCalendar(projectId)
          : Promise.resolve(null),
      );

      promises.push(
        includeMeetings
          ? this.meetingsService.getMeetings(projectId, userId, accessToken, fromDate, toDate)
          : Promise.resolve(null),
      );

      promises.push(
        includeEvents
          ? this.eventsService.getEvents(projectId, userId, accessToken, fromDate, toDate)
          : Promise.resolve(null),
      );

      promises.push(
        includeExpenses
          ? this.economyService.getRecurringCosts(projectId, userId, accessToken).catch(() => null)
          : Promise.resolve(null),
      );

      promises.push(
        includeExpenses
          ? this.economyService.getExpenses(projectId, userId, accessToken).catch(() => null)
          : Promise.resolve(null),
      );

      const [
        videosRes,
        meetingsRes,
        eventsRes,
        recurringCostsRes,
        expensesRes,
      ] = await Promise.all(promises);

      const duration = Date.now() - start;
      this.logger.log(
        `[getCalendarSummary] projectId=${projectId} durationMs=${duration} ` +
        `(videos=${includeVideos}, meetings=${includeMeetings}, events=${includeEvents}, expenses=${includeExpenses})`,
      );

      return {
        videos: videosRes?.videos ?? [],
        meetings: meetingsRes?.meetings ?? [],
        events: eventsRes?.events ?? [],
        recurringCosts: recurringCostsRes?.costs ?? [],
        expenses: expensesRes?.expenses ?? [],
      };
    } catch (error) {
      const duration = Date.now() - start;
      const message =
        error instanceof HttpException
          ? error.getResponse()
          : error instanceof Error
            ? error.message
            : 'Unknown error';
      this.logger.error(
        `[getCalendarSummary] projectId=${projectId} failed after ${duration}ms: ${JSON.stringify(message)}`,
      );

      if (error instanceof HttpException) {
        throw error;
      }

      throw new HttpException(
        'Failed to load calendar summary',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post(':projectId/videos')
  async createVideo(
    @Param('projectId') projectId: string,
    @Request() req: any,
    @Body() body: { title?: string; description?: string; status?: string; template_id?: string; due_date?: string; board_id?: string },
  ) {
    try {
      if (!req.user || !req.user.userId) {
        throw new HttpException('User not authenticated', HttpStatus.UNAUTHORIZED);
      }
      const title = body.title?.trim();
      if (!title) {
        throw new HttpException('Title is required', HttpStatus.BAD_REQUEST);
      }
      const accessToken = extractAccessToken(req);
      return await this.projectsService.createVideo(
        projectId,
        req.user.userId,
        { title, description: body.description, status: body.status, template_id: body.template_id, due_date: body.due_date, board_id: body.board_id },
        accessToken || undefined,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (error instanceof HttpException) throw error;
      if (message.includes('not found')) throw new HttpException(message, HttpStatus.NOT_FOUND);
      if (message.includes('Forbidden') || message.includes('Not a project member')) throw new HttpException(message, HttpStatus.FORBIDDEN);
      throw new HttpException(message || 'Failed to create video', HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }

  @Get(':projectId')
  async getProject(@Param('projectId') projectId: string, @Request() req: any) {
    const url = req.url || req.path || '';
    if (url.includes('/videos/completed')) {
      throw new HttpException('Route not found', HttpStatus.NOT_FOUND);
    }

    try {
      const accessToken = extractAccessToken(req);
      return await this.projectsService.getProject(projectId, req.user.userId, accessToken || undefined);
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      throw new HttpException(
        message || 'Failed to fetch project',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Put(':projectId')
  async updateProject(
    @Param('projectId') projectId: string,
    @Request() req: any,
    @Body() updateProjectDto: UpdateProjectDto,
  ) {
    try {
      const accessToken = extractAccessToken(req);
      return await this.projectsService.updateProject(
        projectId,
        req.user.userId,
        updateProjectDto,
        accessToken || undefined,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not have access')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      throw new HttpException(
        message || 'Failed to update project',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post(':projectId/team-members')
  async addTeamMember(
    @Param('projectId') projectId: string,
    @Request() req: any,
    @Body() addTeamMemberDto: AddTeamMemberDto,
  ) {
    try {
      const accessToken = extractAccessToken(req);
      return await this.projectsService.addTeamMember(
        projectId,
        req.user.userId,
        addTeamMemberDto,
        accessToken || undefined,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not have access') || message.includes('owners and members')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      if (message.includes('already')) {
        throw new HttpException(message, HttpStatus.BAD_REQUEST);
      }
      throw new HttpException(
        message || 'Failed to add team member',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Put(':projectId/team-members/:memberId/role')
  async updateMemberRole(
    @Param('projectId') projectId: string,
    @Param('memberId') memberId: string,
    @Request() req: any,
    @Body() updateMemberRoleDto: UpdateMemberRoleDto,
  ) {
    try {
      const accessToken = extractAccessToken(req);
      return await this.projectsService.updateMemberRole(
        projectId,
        req.user.userId,
        memberId,
        updateMemberRoleDto,
        accessToken || undefined,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not have access') || message.includes('owners and members')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      throw new HttpException(
        message || 'Failed to update member role',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Get(':projectId/users/:userId/display-name')
  async getUserDisplayName(
    @Param('projectId') projectId: string,
    @Param('userId') userId: string,
    @Request() req: any,
  ) {
    try {
      const accessToken = extractAccessToken(req);
      return await this.projectsService.getUserDisplayName(
        projectId,
        req.user.userId,
        userId,
        accessToken || undefined,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      const status = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(
        message || 'Failed to fetch user display name',
        status,
      );
    }
  }

  @Get(':projectId/team-with-names')
  async getTeamWithNames(@Param('projectId') projectId: string, @Request() req: any) {
    try {
      const accessToken = extractAccessToken(req);
      return await this.projectsService.getTeamWithNames(projectId, req.user.userId, accessToken || undefined);
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      const status = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(
        message || 'Failed to fetch team with names',
        status,
      );
    }
  }

  @Get(':projectId/team')
  @Header('Cache-Control', 'private, max-age=30, stale-while-revalidate=60')
  async getTeam(@Param('projectId') projectId: string, @Request() req: any) {
    try {
      if (!req.user || !req.user.userId) {
        throw new HttpException(
          'Authentication required',
          HttpStatus.UNAUTHORIZED,
        );
      }

      const accessToken = extractAccessToken(req);
      const result = await this.projectsService.getTeam(projectId, req.user.userId, accessToken || undefined);

      return result || { members: [], invitations: [] };
    } catch (error: any) {
      if (error instanceof HttpException) {
        throw error;
      }

      return { members: [], invitations: [] };
    }
  }

  @Patch(':projectId/team/:memberId')
  async updateMember(
    @Param('projectId') projectId: string,
    @Param('memberId') memberId: string,
    @Request() req: any,
    @Body() body: UpdateTeamMemberDto,
  ) {
    try {
      const accessToken = extractAccessToken(req);
      return await this.projectsService.updateMember(
        projectId,
        req.user.userId,
        memberId,
        body,
        accessToken || undefined,
      );
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not have access') || message.includes('owners and members')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      throw new HttpException(
        message || 'Failed to update member',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Delete(':projectId/team/:memberId')
  async removeTeamMember(
    @Param('projectId') projectId: string,
    @Param('memberId') memberId: string,
    @Request() req: any,
  ) {
    try {
      const accessToken = extractAccessToken(req);
      return await this.projectsService.removeTeamMember(projectId, memberId, req.user.userId, accessToken || undefined);
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      const status = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(
        message || 'Failed to remove team member',
        status,
      );
    }
  }

  @Get(':projectId/permissions')
  async getPermissions(@Param('projectId') projectId: string, @Request() req: any) {
    try {
      const accessToken = extractAccessToken(req);
      return await this.projectsService.getPermissions(projectId, req.user.userId, accessToken || undefined);
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      const status = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(
        message || 'Failed to fetch permissions',
        status,
      );
    }
  }

  @Post(':projectId/permissions')
  async createPermission(
    @Param('projectId') projectId: string,
    @Request() req: any,
    @Body() body: { role?: string; role_tier?: string; permissions?: Record<string, unknown> },
  ) {
    try {
      const accessToken = extractAccessToken(req);
      return await this.projectsService.createPermission(projectId, req.user.userId, body, accessToken || undefined);
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      const status = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message || 'Failed to create permission', status);
    }
  }

  @Post(':projectId/team/invite')
  async inviteTeamMember(
    @Param('projectId') projectId: string,
    @Request() req: any,
    @Body() inviteTeamMemberDto: InviteTeamMemberDto,
  ) {
    try {
      const accessToken = extractAccessToken(req);
      return await this.projectsService.inviteTeamMember(
        projectId,
        req.user.userId,
        inviteTeamMemberDto,
        accessToken || undefined,
        req.user?.email,
      );
    } catch (error) {
      console.error('[ProjectsController] inviteTeamMember failed:', error);
      const message = error instanceof Error ? error.message : '';
      const status =
        error instanceof HttpException
          ? error.getStatus()
          : HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(
        { error: message || 'Failed to invite team member' },
        status,
      );
    }
  }

  @Delete(':projectId/invitations/:invitationId')
  async cancelInvitation(
    @Param('projectId') projectId: string,
    @Param('invitationId') invitationId: string,
    @Request() req: any,
  ) {
    try {
      const accessToken = extractAccessToken(req);
      return await this.projectsService.cancelInvitation(
        projectId,
        req.user.userId,
        invitationId,
        accessToken || undefined,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      const status =
        error instanceof HttpException
          ? error.getStatus()
          : HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(
        message || 'Failed to cancel invitation',
        status,
      );
    }
  }

  @Post(':projectId/invitations/:invitationId/resend')
  async resendInvitation(
    @Param('projectId') projectId: string,
    @Param('invitationId') invitationId: string,
    @Request() req: any,
  ) {
    try {
      return await this.projectsService.resendInvitation(
        projectId,
        req.user.userId,
        invitationId,
        req.user?.email,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      const status =
        error instanceof HttpException
          ? error.getStatus()
          : HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(
        message || 'Failed to resend invitation',
        status,
      );
    }
  }

  @Post(':projectId/tasks/from-chat')
  async createTaskFromChat(
    @Param('projectId') projectId: string,
    @Body() body: { title: string; description?: string; deadline?: string; assignedToUserId?: string; contextMessages?: Array<{ content: string; user_name?: string; created_at?: string }>; sourceMessageId?: string },
    @Request() req: any,
  ) {
    if (!req.user?.userId) {
      throw new HttpException('User not authenticated', HttpStatus.UNAUTHORIZED);
    }
    if (!body?.title || typeof body.title !== 'string') {
      throw new HttpException('Title is required', HttpStatus.BAD_REQUEST);
    }
    const { googleTaskId, googleError } = await this.googleTasksService.createTaskFromChat(
      req.user.userId,
      body,
      projectId,
    );
    return { ok: true, googleTaskId, googleError };
  }
}
