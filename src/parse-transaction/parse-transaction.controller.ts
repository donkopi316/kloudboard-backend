import {
  Body,
  Controller,
  HttpException,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { ParseTransactionBodyDto } from './dto/parse-transaction.dto';
import { ParseTransactionService } from './parse-transaction.service';

@Controller('api')
@UseGuards(SupabaseAuthGuard)
export class ParseTransactionController {
  constructor(private readonly parseTransactionService: ParseTransactionService) {}

  @Post('parse-transaction')
  async parse(@Body() body: ParseTransactionBodyDto) {
    const message = body?.message?.trim();
    const type = body?.type ?? 'income';
    if (type !== 'income' && type !== 'expense') {
      throw new HttpException('type must be income or expense', HttpStatus.BAD_REQUEST);
    }
    // Prefer Meta Llama via Groq when GROQ_API_KEY is set; otherwise use rule-based parser
    const llmData = await this.parseTransactionService.parseWithLlm(message || '', type);
    const data = llmData ?? this.parseTransactionService.parse(message || '', type);
    return { data };
  }
}
