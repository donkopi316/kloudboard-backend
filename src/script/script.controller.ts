import {
  Body,
  Controller,
  HttpException,
  HttpStatus,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { ScriptService } from './script.service';

@Controller('api')
@UseGuards(SupabaseAuthGuard)
export class ScriptController {
  constructor(private readonly scriptService: ScriptService) {}

  @Post('finalize-script')
  async finalizeScript(@Body() body: { scriptId: string }, @Req() req: any) {
    const scriptId = body?.scriptId;
    if (!scriptId) {
      throw new HttpException('scriptId is required', HttpStatus.BAD_REQUEST);
    }
    try {
      return await this.scriptService.finalizeScript(
        scriptId,
        req.user?.userId,
        req.headers?.authorization?.replace('Bearer ', ''),
      );
    } catch (e: any) {
      if (e instanceof HttpException) throw e;
      throw new HttpException(
        e?.message || 'Failed to finalize script',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post('chat-script')
  async chatScript(
    @Body() body: { scriptId: string; messages: Array<{ role: string; content: string }> },
    @Req() req: any,
  ) {
    return this.scriptService.chatScript(
      body,
      req.user?.userId,
      req.headers?.authorization?.replace('Bearer ', ''),
    );
  }

  @Post('generate-script')
  async generateScript(@Req() req: any) {
    return this.scriptService.generateScript(
      req,
      req.user?.userId,
      req.headers?.authorization?.replace('Bearer ', ''),
    );
  }

  @Post('rewrite-text')
  async rewriteText(@Req() req: any) {
    return this.scriptService.rewriteText(
      req,
      req.user?.userId,
      req.headers?.authorization?.replace('Bearer ', ''),
    );
  }
}
