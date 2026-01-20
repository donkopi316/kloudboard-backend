import {
  Controller,
  Get,
  Post,
  Delete,
  Param,
  Body,
  Query,
  UseGuards,
  Request,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { MemoryService } from './memory.service';
import { ApproveMemoryDto } from './dto/approve-memory.dto';

@Controller('api/memory')
@UseGuards(AuthGuard('jwt'))
export class MemoryController {
  constructor(private memoryService: MemoryService) {}

  @Get('active')
  async getActiveMemories(@Request() req: any) {
    try {
      const authHeader = req.headers.authorization;
      const accessToken = authHeader && authHeader.startsWith('Bearer ') 
        ? authHeader.slice(7) 
        : null;
      
      return await this.memoryService.getActiveMemories(req.user.userId, accessToken);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to fetch active memories';
      const status = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message, status);
    }
  }

  @Get('pending')
  async getPendingMemories(@Request() req: any) {
    try {
      const authHeader = req.headers.authorization;
      const accessToken = authHeader && authHeader.startsWith('Bearer ') 
        ? authHeader.slice(7) 
        : null;
      
      return await this.memoryService.getPendingMemories(req.user.userId, accessToken);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to fetch pending memories';
      const status = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message, status);
    }
  }

  @Delete('active/:id')
  async deleteMemory(@Param('id') id: string, @Request() req: any) {
    try {
      const authHeader = req.headers.authorization;
      const accessToken = authHeader && authHeader.startsWith('Bearer ') 
        ? authHeader.slice(7) 
        : null;
      
      return await this.memoryService.deleteMemory(id, req.user.userId, accessToken);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to delete memory';
      const status = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message, status);
    }
  }

  @Post('pending/approve')
  async approveMemory(@Body() approveMemoryDto: ApproveMemoryDto, @Request() req: any) {
    try {
      const authHeader = req.headers.authorization;
      const accessToken = authHeader && authHeader.startsWith('Bearer ') 
        ? authHeader.slice(7) 
        : null;
      
      if (approveMemoryDto.action === 'approve') {
        return await this.memoryService.approveMemory(approveMemoryDto.memoryId, req.user.userId, accessToken);
      } else {
        return await this.memoryService.rejectMemory(approveMemoryDto.memoryId, req.user.userId, accessToken);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to process memory';
      const status = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message, status);
    }
  }

  @Post('pending/approve-all')
  async approveAllMemories(@Body() body: { projectId: string }, @Request() req: any) {
    try {
      const authHeader = req.headers.authorization;
      const accessToken = authHeader && authHeader.startsWith('Bearer ') 
        ? authHeader.slice(7) 
        : null;
      
      return await this.memoryService.approveAllMemories(body.projectId, req.user.userId, accessToken);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to approve all memories';
      const status = error instanceof HttpException ? error.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message, status);
    }
  }
}
