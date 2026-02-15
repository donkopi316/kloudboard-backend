import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DotsService } from './dots.service';

@Module({
  imports: [ConfigModule],
  providers: [DotsService],
  exports: [DotsService],
})
export class DotsModule {}
