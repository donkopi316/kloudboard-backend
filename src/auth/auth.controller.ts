import { Controller, Post, Body, Get, Patch, Req, UseGuards, HttpException, HttpStatus, BadRequestException } from '@nestjs/common';
import { AuthService } from './auth.service';
import { SignUpDto } from './dto/sign-up.dto';
import { SignInDto } from './dto/sign-in.dto';
import { AuthResponseDto } from './dto/auth-response.dto';
import { SupabaseAuthGuard } from './guards/supabase-auth.guard';

@Controller('api/auth')
export class AuthController {
  constructor(private authService: AuthService) { }

  @Post('check-email')
  async checkEmail(@Body('email') email: string) {
    if (!email || typeof email !== 'string') {
      throw new BadRequestException('email is required');
    }
    return this.authService.checkEmailExists(email.trim().toLowerCase());
  }

  @Post('signup')
  async signUp(@Body() signUpDto: SignUpDto): Promise<AuthResponseDto> {
    return this.authService.signUp(signUpDto);
  }

  @Post('signin')
  async signIn(@Body() signInDto: SignInDto): Promise<AuthResponseDto> {
    return this.authService.signIn(signInDto);
  }

  @Post('exchange-code')
  async exchangeCode(@Body('code') code: string): Promise<AuthResponseDto> {
    return this.authService.exchangeCodeForSession(code);
  }

  @Post('refresh')
  async refreshToken(
    @Body('refreshToken') refreshToken: string,
  ): Promise<AuthResponseDto> {
    return this.authService.refreshToken(refreshToken);
  }

  @Post('signout')
  async signOut(@Req() req: any): Promise<AuthResponseDto> {
    return this.authService.signOut(req.headers.authorization);
  }

  @Get('get-me')
  @UseGuards(SupabaseAuthGuard)
  async getMe(@Req() req: any): Promise<AuthResponseDto> {
    if (!req.user || !req.user.userId) {
      throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    }

    if (!req.betaData) {
      req.betaData = null;
    }

    return this.authService.getMe({ user: req.user, betaData: req.betaData });
  }

  @Patch('update-profile')
  @UseGuards(SupabaseAuthGuard)
  async updateProfile(
    @Req() req: any,
    @Body('full_name') fullName: string | undefined,
  ) {
    if (!req.user?.userId) {
      throw new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED);
    }
    if (typeof fullName !== 'string' || !fullName.trim()) {
      throw new BadRequestException('full_name is required');
    }
    await this.authService.syncFullNameToPayoutLines(req.user.userId, fullName.trim());
    return { success: true };
  }
}
