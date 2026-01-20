import { SupabaseService } from '../supabase/supabase.service';
export declare class EconomyService {
    private supabaseService;
    constructor(supabaseService: SupabaseService);
    getIncome(projectId: string, userId: string, accessToken?: string): Promise<{
        income: any[];
    }>;
    getExpenses(projectId: string, userId: string, accessToken?: string): Promise<{
        expenses: any[];
    }>;
    deleteIncome(incomeId: string, userId: string, accessToken?: string): Promise<{
        success: boolean;
    }>;
    deleteExpense(expenseId: string, userId: string, accessToken?: string): Promise<{
        success: boolean;
    }>;
    getRecurringCosts(projectId: string, userId: string, accessToken?: string): Promise<{
        costs: any[];
    }>;
    getOverview(projectId: string, userId: string, accessToken?: string): Promise<{
        view_type: string;
        overview: {
            total_income: number;
            total_expenses: number;
            net_profit: number;
            pending_payouts: number;
            completed_payouts: number;
        };
        wallet?: undefined;
    } | {
        view_type: string;
        wallet: {
            total_earned: number;
            pending_payouts: number;
            completed_payouts: number;
            available_balance: number;
        };
        overview?: undefined;
    }>;
    getPayoutLines(projectId: string, userId: string, accessToken?: string, status?: string, freelancerUserId?: string, limit?: number): Promise<{
        payout_lines: any[];
        total: number;
    }>;
    approvePayoutLines(projectId: string, userId: string, payoutLineIds: string[], accessToken?: string): Promise<{
        success: boolean;
    }>;
    denyPayoutLines(projectId: string, userId: string, payoutLineIds: string[], accessToken?: string): Promise<{
        success: boolean;
    }>;
    executePayoutLines(projectId: string, userId: string, payoutLineIds: string[], accessToken?: string): Promise<{
        success: boolean;
    }>;
    getGenerateRecurring(projectId: string, userId: string, accessToken: string | undefined, days?: number): Promise<{
        upcoming: any[];
    }>;
    postGenerateRecurring(projectId: string, userId: string, accessToken: string | undefined): Promise<{
        generated: number;
        message: string;
    }>;
    private verifyProjectAccess;
}
//# sourceMappingURL=economy.service.d.ts.map