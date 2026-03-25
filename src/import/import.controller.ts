import { Controller, Get, Param, Query, UseGuards, HttpException, HttpStatus } from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { ImportService } from './import.service';

@Controller('api/import')
@UseGuards(SupabaseAuthGuard)
export class ImportController {
  constructor(private readonly importService: ImportService) {}

  @Get('trello/auth-url')
  getTrelloAuthUrl(@Query('return_url') returnUrl: string) {
    if (!returnUrl) {
      throw new HttpException('return_url query parameter is required', HttpStatus.BAD_REQUEST);
    }
    return { url: this.importService.getTrelloAuthUrl(returnUrl) };
  }

  @Get('trello/boards')
  getTrelloBoards(@Query('trello_token') trelloToken: string) {
    if (!trelloToken) {
      throw new HttpException('trello_token query parameter is required', HttpStatus.BAD_REQUEST);
    }
    return this.importService.fetchTrelloBoards(trelloToken);
  }

  @Get('trello/boards/:boardId')
  getTrelloBoardData(
    @Param('boardId') boardId: string,
    @Query('trello_token') trelloToken: string,
  ) {
    if (!trelloToken) {
      throw new HttpException('trello_token query parameter is required', HttpStatus.BAD_REQUEST);
    }
    return this.importService.fetchTrelloBoardData(trelloToken, boardId);
  }
}
