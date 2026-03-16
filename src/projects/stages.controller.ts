import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  UseGuards,
  Request,
  Param,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { StagesService } from './stages.service';
import { CreateStageDto } from './dto/create-stage.dto';
import { UpdateStageDto } from './dto/update-stage.dto';
import { extractAccessToken } from '../common/utils/request.util';

@Controller('api/projects/:projectId/stages')
@UseGuards(SupabaseAuthGuard)
export class StagesController {
  constructor(private stagesService: StagesService) { }

  @Get()
  async getStages(@Param('projectId') projectId: string, @Request() req: any) {
    try {
      if (!req.user?.userId) {
        throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
      }

      const accessToken = extractAccessToken(req);
      console.log('req.user.userId :>> ', req.user.userId);
      console.log('projectId :>> ', projectId);
      return await this.stagesService.getStages(projectId, req.user.userId, accessToken);
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      throw new HttpException(
        message || 'Failed to fetch stages',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post()
  async createStage(
    @Param('projectId') projectId: string,
    @Request() req: any,
    @Body() createStageDto: CreateStageDto,
  ) {
    try {
      if (!req.user?.userId) {
        throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
      }

      return await this.stagesService.createStage(
        projectId,
        req.user.userId,
        createStageDto,
      );
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not have access')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      throw new HttpException(
        message || 'Failed to create stage',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Patch(':stageId')
  async updateStage(
    @Param('projectId') projectId: string,
    @Param('stageId') stageId: string,
    @Request() req: any,
    @Body() updateStageDto: UpdateStageDto,
  ) {
    try {
      if (!req.user?.userId) {
        throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
      }
      return await this.stagesService.updateStage(
        projectId,
        stageId,
        req.user.userId,
        updateStageDto,
      );
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not have access')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      throw new HttpException(
        message || 'Failed to update stage',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Delete(':stageId')
  async deleteStage(
    @Param('projectId') projectId: string,
    @Param('stageId') stageId: string,
    @Request() req: any,
  ) {
    try {
      if (!req.user?.userId) {
        throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
      }
      return await this.stagesService.deleteStage(
        projectId,
        stageId,
        req.user.userId,
      );
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      const message = error instanceof Error ? error.message : '';
      if (message.includes('not have access')) {
        throw new HttpException(message, HttpStatus.FORBIDDEN);
      }
      if (message.includes('not found')) {
        throw new HttpException(message, HttpStatus.NOT_FOUND);
      }
      if (message.includes('has videos')) {
        throw new HttpException(message, HttpStatus.BAD_REQUEST);
      }
      throw new HttpException(
        message || 'Failed to delete stage',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }
}
