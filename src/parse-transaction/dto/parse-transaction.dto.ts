import { IsOptional, IsString, IsIn, IsArray, IsObject, IsBoolean } from 'class-validator';

export class ParseTransactionBodyDto {
  @IsOptional()
  @IsString()
  message?: string;

  @IsOptional()
  @IsIn(['income', 'expense'])
  type?: 'income' | 'expense';

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  existingPaymentSources?: string[];

  @IsOptional()
  @IsObject()
  currentData?: Record<string, unknown>;

  @IsOptional()
  @IsBoolean()
  isEditing?: boolean;
}

export interface ParsedTransactionResponse {
  name: string;
  amount: number;
  date: string;
  category?: string;
  payment_source?: string;
  notes?: string;
  description?: string;
  reference_link?: string;
  is_recurring: boolean;
  recurring_interval?: 'daily' | 'weekly' | 'monthly' | 'yearly';
  client_name?: string;
  assigned_to?: string;
}
