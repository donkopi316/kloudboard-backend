import {
  Controller,
  Post,
  Get,
  Body,
  Query,
  Request,
  HttpException,
  HttpStatus,
  UsePipes,
} from '@nestjs/common';
import { ValidationPipe } from '@nestjs/common';
import { BetaService } from './beta.service';
import { BetaSignupDto } from './dto/beta-signup.dto';
import { SupabaseService } from '../supabase/supabase.service';

@Controller('api/beta')
export class BetaController {
  constructor(
    private betaService: BetaService,
    private supabaseService: SupabaseService,
  ) { }

  @Post('signup')
  async signup(@Body() betaSignupDto: BetaSignupDto) {
    try {
      return await this.betaService.signup(betaSignupDto);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to sign up';
      const status =
        error instanceof HttpException
          ? error.getStatus()
          : HttpStatus.INTERNAL_SERVER_ERROR;
      throw new HttpException(message, status);
    }
  }

  @Get('status')
  @UsePipes(
    new ValidationPipe({
      whitelist: false,
      forbidNonWhitelisted: false,
      transform: false,
    }),
  )
  async checkStatus(
    @Query('email') emailParam: string | undefined,
    @Request() req: any,
  ) {
    let email: string | null = null;

    if (emailParam && typeof emailParam === 'string') {
      try {
        email = decodeURIComponent(emailParam.trim());
        if (email.includes('@') && email.length > 5) {
          return await this.betaService.checkBetaStatus(email);
        }
      } catch { }
    }

    if (!email && req?.query?.email) {
      const q = Array.isArray(req.query.email)
        ? req.query.email[0]
        : req.query.email;
      if (q && typeof q === 'string') {
        try {
          email = decodeURIComponent(String(q).trim());
          if (email.includes('@') && email.length > 5) {
            return await this.betaService.checkBetaStatus(email);
          }
        } catch { }
      }
    }

    if (!email) {
      try {
        const rawUrl = req?.originalUrl || req?.url || '';
        if (rawUrl.includes('email=')) {
          const match = rawUrl.match(/[?&]email=([^&]+)/);
          if (match && match[1]) {
            email = decodeURIComponent(match[1].trim());
            if (email.includes('@') && email.length > 5) {
              return await this.betaService.checkBetaStatus(email);
            }
          }
        }
      } catch { }
    }

    if (req.user?.email) {
      return await this.betaService.checkBetaStatus(req.user.email);
    }

    throw new HttpException(
      'Email is required in query parameter',
      HttpStatus.BAD_REQUEST,
    );
  }
}
