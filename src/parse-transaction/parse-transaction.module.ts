import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ParseTransactionController } from './parse-transaction.controller';
import { ParseTransactionService } from './parse-transaction.service';

@Module({
  imports: [AuthModule],
  controllers: [ParseTransactionController],
  providers: [ParseTransactionService],
})
export class ParseTransactionModule {}
