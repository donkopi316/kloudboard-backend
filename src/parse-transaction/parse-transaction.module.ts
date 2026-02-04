import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AuthModule } from '../auth/auth.module';
import { ParseTransactionController } from './parse-transaction.controller';
import { ParseTransactionService } from './parse-transaction.service';

@Module({
  imports: [ConfigModule, AuthModule],
  controllers: [ParseTransactionController],
  providers: [ParseTransactionService],
})
export class ParseTransactionModule {}
