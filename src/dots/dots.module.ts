import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DotsHttpClient } from './dots-http.client';
import { DotsService } from './dots.service';

@Module({
  imports: [ConfigModule],
  providers: [DotsHttpClient, DotsService],
  exports: [DotsService],
})
export class DotsModule {}
