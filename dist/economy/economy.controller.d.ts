import { EconomyService } from './economy.service';
export declare class EconomyController {
    private economyService;
    constructor(economyService: EconomyService);
    getIncome(projectId: string, req: any): Promise<{
        income: any[];
    }>;
    getExpenses(projectId: string, req: any): Promise<{
        expenses: any[];
    }>;
    getRecurringCosts(projectId: string, req: any): Promise<{
        costs: any[];
    }>;
    deleteIncome(projectId: string, incomeId: string, req: any): Promise<{
        success: boolean;
    }>;
    deleteExpense(projectId: string, expenseId: string, req: any): Promise<{
        success: boolean;
    }>;
    getOverview(projectId: string, req: any): Promise<{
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
    getGenerateRecurring(projectId: string, days: string, req: any): Promise<{
        upcoming: any[];
    }>;
    postGenerateRecurring(projectId: string, req: any): Promise<{
        generated: number;
        message: string;
    }>;
    getPayoutLines(projectId: string, req: any, status?: string, freelancerUserId?: string, limit?: string): Promise<{
        payout_lines: any[];
        total: number;
    }>;
    approvePayoutLines(projectId: string, req: any, body: {
        payout_line_ids: string[];
    }): Promise<{
        success: boolean;
    }>;
    denyPayoutLines(projectId: string, req: any, body: {
        payout_line_ids: string[];
    }): Promise<{
        success: boolean;
    }>;
    executePayoutLines(projectId: string, req: any, body: {
        payout_line_ids: string[];
    }): Promise<{
        success: boolean;
    }>;
}
//# sourceMappingURL=economy.controller.d.ts.map