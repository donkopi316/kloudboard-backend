import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createGroq } from '@ai-sdk/groq';
import { generateText } from 'ai';
import { z } from 'zod';
import { ParsedTransactionResponse } from './dto/parse-transaction.dto';

const parsedTransactionSchema = z.object({
  name: z.string(),
  amount: z.number(),
  date: z.string(),
  category: z.string().optional(),
  payment_source: z.string().optional(),
  notes: z.string().optional(),
  description: z.string().optional(),
  reference_link: z.string().optional(),
  is_recurring: z.boolean(),
  recurring_interval: z.enum(['daily', 'weekly', 'monthly', 'yearly']).optional(),
  client_name: z.string().optional(),
  assigned_to: z.string().optional(),
});

/**
 * Heuristic parser for natural-language transaction input.
 * Examples: "2000", "2000 from Acme Corp for website project", "500 for Adobe subscription monthly"
 * When GROQ_API_KEY is set, uses Meta Llama via Groq for better parsing (optional).
 */
@Injectable()
export class ParseTransactionService {
  constructor(private readonly config: ConfigService) {}

  /** Use Meta Llama (via Groq) to parse natural language into structured transaction. */
  async parseWithLlm(message: string, type: 'income' | 'expense'): Promise<ParsedTransactionResponse | null> {
    const apiKey = this.config.get<string>('GROQ_API_KEY');
    if (!apiKey?.trim()) return null;

    const groq = createGroq({ apiKey });
    const today = new Date().toISOString().slice(0, 10);

    try {
      const { text } = await generateText({
        model: groq('llama-3.1-8b-instant'),
        system: `You are a precise assistant that extracts transaction fields from natural language.
Reply with ONLY a single JSON object, no markdown or explanation. Use "${today}" for date when not specified.
Use positive numbers for amounts. Transaction type: ${type}.
Required keys: name (string), amount (number), date (YYYY-MM-DD), is_recurring (boolean).
Optional: category, payment_source, notes, description, reference_link, recurring_interval (daily|weekly|monthly|yearly), client_name, assigned_to.`,
        prompt: `Parse this ${type} transaction into JSON: "${message}"`,
        maxRetries: 1,
      });

      const raw = text.trim().replace(/^```json\s*/i, '').replace(/\s*```\s*$/i, '').trim();
      const parsed = JSON.parse(raw) as unknown;
      const object = parsedTransactionSchema.parse(parsed);

      return {
        name: object.name ?? '',
        amount: Number(object.amount) || 0,
        date: object.date ?? today,
        category: object.category,
        payment_source: object.payment_source,
        notes: object.notes,
        description: object.description,
        reference_link: object.reference_link,
        is_recurring: object.is_recurring ?? false,
        recurring_interval: object.recurring_interval,
        client_name: object.client_name,
        assigned_to: object.assigned_to,
      };
    } catch {
      return null;
    }
  }

  parse(message: string, type: 'income' | 'expense'): ParsedTransactionResponse {
    const trimmed = message.trim();
    if (!trimmed) {
      return this.defaultResponse(type);
    }

    const today = new Date();
    const dateStr = this.formatDate(today);

    // Extract amount: digits with optional $, commas, decimals (e.g. 2000, $2,000.50)
    const amountMatch = trimmed.match(
      /(\$?\s*[\d,]+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(?:dollars?|usd)?/i,
    );
    const amount = amountMatch
      ? Math.abs(parseFloat(amountMatch[1].replace(/[$,]/g, '')))
      : 0;

    // Recurring keywords (use RegExp for patterns containing /)
    const recurringRegex = new RegExp(
      '\\b(monthly|weekly|yearly|daily|recurring|every month|each month|per month|/month|/week|/year)\\b',
      'i',
    );
    const isRecurring = recurringRegex.test(trimmed);
    let recurringInterval: 'daily' | 'weekly' | 'monthly' | 'yearly' | undefined;
    if (isRecurring) {
      if (new RegExp('\\b(daily|each day|/day)\\b', 'i').test(trimmed))
        recurringInterval = 'daily';
      else if (new RegExp('\\b(weekly|each week|/week|per week)\\b', 'i').test(trimmed))
        recurringInterval = 'weekly';
      else if (new RegExp('\\b(yearly|annual|each year|/year|per year)\\b', 'i').test(trimmed))
        recurringInterval = 'yearly';
      else recurringInterval = 'monthly';
    }

    // Try to extract title/description: "from X for Y", "for Y", "from X"
    let name = '';
    const forMatch = trimmed.match(/\bfor\s+([^.]+?)(?:\s+monthly|\s+weekly|$)/i);
    const fromMatch = trimmed.match(/\bfrom\s+([^.]+?)(?:\s+for\s|$)/i);
    if (forMatch) {
      name = forMatch[1].trim();
    }
    if (fromMatch && !name) {
      name = fromMatch[1].trim();
    }
    if (!name && amountMatch) {
      // Use part after amount as title if present
      const afterAmount = trimmed
        .replace(amountMatch[0], '')
        .replace(/^\s*(?:dollars?|usd)\s*/i, '')
        .trim();
      if (afterAmount) {
        name = afterAmount.replace(/\s+(?:monthly|weekly|yearly|recurring)$/i, '').trim();
      }
    }
    if (!name) {
      name = type === 'income' ? `Income ${amount}` : `Expense ${amount}`;
    }

    return {
      name,
      amount,
      date: dateStr,
      is_recurring: isRecurring,
      recurring_interval: recurringInterval,
      notes: trimmed !== name ? trimmed : undefined,
      description: trimmed !== name ? trimmed : undefined,
    };
  }

  private formatDate(d: Date): string {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  private defaultResponse(type: 'income' | 'expense'): ParsedTransactionResponse {
    const today = new Date();
    const y = today.getFullYear();
    const m = String(today.getMonth() + 1).padStart(2, '0');
    const day = String(today.getDate()).padStart(2, '0');
    return {
      name: '',
      amount: 0,
      date: `${y}-${m}-${day}`,
      is_recurring: false,
    };
  }
}
