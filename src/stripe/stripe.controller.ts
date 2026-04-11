import {
  Controller,
  Post,
  Body,
  Request,
  UseGuards,
} from '@nestjs/common';
import { SupabaseAuthGuard } from '../auth/guards/supabase-auth.guard';
import { StripeService } from './stripe.service';
import { CreateCheckoutSessionDto } from './dto/create-checkout-session.dto';
import { CreateTokenPurchaseDto } from './dto/create-token-purchase.dto';

@Controller('api/stripe')
@UseGuards(SupabaseAuthGuard)
export class StripeController {
  constructor(private readonly stripeService: StripeService) {}

  @Post('create-checkout-session')
  async createCheckoutSession(
    @Body() dto: CreateCheckoutSessionDto,
    @Request() req: any,
  ) {
    const { userId, email } = req.user;

    if (dto.type === 'pro') {
      return this.stripeService.createCheckoutSession(userId, email, {
        type: 'pro',
        interval: dto.interval!,
        workspaceId: dto.workspaceId!,
      });
    }

    return this.stripeService.createCheckoutSession(userId, email, {
      type: 'storage',
      tier: dto.tier!,
    });
  }

  @Post('create-token-purchase')
  async createTokenPurchase(
    @Body() dto: CreateTokenPurchaseDto,
    @Request() req: any,
  ) {
    const { userId, email } = req.user;
    return this.stripeService.createTokenPurchase(userId, email, dto.pack);
  }

  @Post('create-portal-session')
  async createPortalSession(@Request() req: any) {
    const { userId, email } = req.user;
    return this.stripeService.createPortalSession(userId, email);
  }
}
