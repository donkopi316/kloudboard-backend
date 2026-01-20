import { Injectable, NotFoundException, InternalServerErrorException, ForbiddenException } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';

@Injectable()
export class EconomyService {
  constructor(private supabaseService: SupabaseService) {}


  async getIncome(projectId: string, userId: string, accessToken?: string) {
    const supabase = accessToken 
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    await this.verifyProjectAccess(projectId, userId, supabase, 'can_view_income', 'can_view_economy');

    const { data, error } = await supabase
      .from('income')
      .select('*')
      .eq('project_id', projectId)
      .order('date', { ascending: false });

    if (error) {
      throw new InternalServerErrorException(`Failed to fetch income: ${error.message}`);
    }

    return { income: data || [] };
  }


  async getExpenses(projectId: string, userId: string, accessToken?: string) {
    const supabase = accessToken 
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    await this.verifyProjectAccess(projectId, userId, supabase, 'can_view_economy');

    const { data, error } = await supabase
      .from('expenses')
      .select('*')
      .eq('project_id', projectId)
      .order('date', { ascending: false });

    if (error) {
      throw new InternalServerErrorException(`Failed to fetch expenses: ${error.message}`);
    }

    return { expenses: data || [] };
  }


  async deleteIncome(incomeId: string, userId: string, accessToken?: string) {
    const supabase = accessToken 
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    const { data: income, error: fetchError } = await supabase
      .from('income')
      .select('project_id')
      .eq('id', incomeId)
      .single();

    if (fetchError || !income) {
      throw new NotFoundException('Income not found');
    }

    await this.verifyProjectAccess(income.project_id, userId, supabase, 'can_view_income', 'can_view_economy');

    const { error } = await supabase
      .from('income')
      .delete()
      .eq('id', incomeId);

    if (error) {
      throw new InternalServerErrorException(`Failed to delete income: ${error.message}`);
    }

    return { success: true };
  }


  async deleteExpense(expenseId: string, userId: string, accessToken?: string) {
    const supabase = accessToken 
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    const { data: expense, error: fetchError } = await supabase
      .from('expenses')
      .select('project_id')
      .eq('id', expenseId)
      .single();

    if (fetchError || !expense) {
      throw new NotFoundException('Expense not found');
    }

    await this.verifyProjectAccess(expense.project_id, userId, supabase, 'can_view_economy');

    const { error } = await supabase
      .from('expenses')
      .delete()
      .eq('id', expenseId);

    if (error) {
      throw new InternalServerErrorException(`Failed to delete expense: ${error.message}`);
    }

    return { success: true };
  }


  async getRecurringCosts(projectId: string, userId: string, accessToken?: string) {
    const supabase = accessToken 
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    await this.verifyProjectAccess(projectId, userId, supabase, 'can_view_economy');

    const costs: any[] = [];

    const { data: configs, error: configsError } = await supabase
      .from('member_payout_configs')
      .select(`
        id,
        member_id,
        payout_type,
        amount,
        frequency,
        project_members!inner (
          user_id,
          full_name
        )
      `)
      .eq('project_id', projectId)
      .neq('payout_type', 'none');

    if (!configsError && configs) {
      const userIds = configs.map((c: any) => c.project_members?.user_id).filter(Boolean);
      const { data: usersData } = userIds.length > 0
        ? await supabase
            .from('users')
            .select('id, avatar_url, email')
            .in('id', userIds)
        : { data: [] };
      const usersMap = new Map(usersData?.map((u: any) => [u.id, u]) || []);

      configs.forEach((config: any) => {
        const member = config.project_members;
        const userId = member?.user_id;
        const userRecord = userId ? usersMap.get(userId) : null;

        if (config.payout_type === 'recurring' && config.frequency) {
          let monthlyCost = 0;
          switch (config.frequency) {
            case 'weekly':
              monthlyCost = config.amount * 4.33;
              break;
            case 'biweekly':
              monthlyCost = config.amount * 2.17;
              break;
            case 'monthly':
            default:
              monthlyCost = config.amount;
              break;
          }

          costs.push({
            id: config.id,
            name: member?.full_name || 'Member',
            amount: config.amount,
            frequency: config.frequency,
            type: 'recurring',
            category: 'wage',
            member_id: config.member_id,
            member_name: member?.full_name,
            member_email: userRecord?.email,
            member_avatar: userRecord?.avatar_url,
            monthly_cost: monthlyCost,
            next_payment_date: null,
          });
        }
      });
    }

    const { data: expenses, error: expensesError } = await supabase
      .from('expenses')
      .select('*')
      .eq('project_id', projectId)
      .not('frequency', 'is', null)
      .order('created_at', { ascending: false });

    if (!expensesError && expenses) {
      expenses.forEach((expense: any) => {
        costs.push({
          id: expense.id,
          name: expense.name || expense.description,
          amount: expense.amount,
          frequency: expense.frequency,
          type: 'recurring',
          category: expense.category || 'expense',
          next_payment_date: expense.next_payment_date || expense.recurring_start_date,
          created_at: expense.created_at,
        });
      });
    }

    return { costs };
  }


  async getOverview(projectId: string, userId: string, accessToken?: string) {
    try {
      const supabase = accessToken 
        ? await this.supabaseService.getAuthenticatedClient(accessToken)
        : this.supabaseService.getClient();

      await this.verifyProjectAccess(projectId, userId, supabase, 'can_view_economy');

      const { data: member } = await supabase
        .from('project_members')
        .select('role, role_tier')
        .eq('project_id', projectId)
        .eq('user_id', userId)
        .single();

      const isAdmin = member?.role === 'admin' || member?.role === 'owner' || member?.role_tier === 'admin';
      
      if (isAdmin) {
        return {
          view_type: 'admin',
          overview: {
            total_income: 0,
            total_expenses: 0,
            net_profit: 0,
            pending_payouts: 0,
            completed_payouts: 0,
          }
        };
      } else {
        return {
          view_type: 'freelancer',
          wallet: {
            total_earned: 0,
            pending_payouts: 0,
            completed_payouts: 0,
            available_balance: 0,
          }
        };
      }
    } catch {
      return {
        view_type: 'freelancer',
        wallet: {
          total_earned: 0,
          pending_payouts: 0,
          completed_payouts: 0,
          available_balance: 0,
        }
      };
    }
  }


  async getPayoutLines(
    projectId: string,
    userId: string,
    accessToken?: string,
    status?: string,
    freelancerUserId?: string,
    limit: number = 100,
  ) {
    try {
      const supabase = accessToken 
        ? await this.supabaseService.getAuthenticatedClient(accessToken)
        : this.supabaseService.getClient();

      await this.verifyProjectAccess(projectId, userId, supabase, 'can_view_economy');

      let query = supabase
        .from('payout_lines')
        .select('*')
        .eq('project_id', projectId);

      if (status) {
        const statuses = status.split(',');
        if (statuses.length === 1) {
          query = query.eq('status', statuses[0]);
        } else {
          query = query.in('status', statuses);
        }
      }

      if (freelancerUserId) {
        query = query.eq('freelancer_user_id', freelancerUserId);
      }

      const { data: payoutLines, error } = await query
        .order('created_at', { ascending: false })
        .limit(limit);

      if (error) {
        return { payout_lines: [], total: 0 };
      }

      return { payout_lines: payoutLines || [], total: payoutLines?.length || 0 };
    } catch {
      return { payout_lines: [], total: 0 };
    }
  }


  async approvePayoutLines(
    projectId: string,
    userId: string,
    payoutLineIds: string[],
    accessToken?: string,
  ) {
    try {
      const supabase = accessToken 
        ? await this.supabaseService.getAuthenticatedClient(accessToken)
        : this.supabaseService.getClient();

      await this.verifyProjectAccess(projectId, userId, supabase, 'can_view_economy');

      const { error } = await supabase
        .from('payout_lines')
        .update({ status: 'approved_unpaid', updated_at: new Date().toISOString() })
        .in('id', payoutLineIds)
        .eq('project_id', projectId)
        .eq('status', 'pending_approval');

      if (error) {
        throw new Error(`Failed to approve payout lines: ${error.message}`);
      }

      return { success: true };
    } catch (error) {
      throw error;
    }
  }


  async denyPayoutLines(
    projectId: string,
    userId: string,
    payoutLineIds: string[],
    accessToken?: string,
  ) {
    const supabase = accessToken 
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    await this.verifyProjectAccess(projectId, userId, supabase, 'can_view_economy');

    const { error } = await supabase
      .from('payout_lines')
      .update({ status: 'denied', updated_at: new Date().toISOString() })
      .in('id', payoutLineIds)
      .eq('project_id', projectId)
      .in('status', ['pending_approval', 'approved_unpaid']);

    if (error) {
      throw new Error(`Failed to deny payout lines: ${error.message}`);
    }

    return { success: true };
  }


  async executePayoutLines(
    projectId: string,
    userId: string,
    payoutLineIds: string[],
    accessToken?: string,
  ) {
    const supabase = accessToken 
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    await this.verifyProjectAccess(projectId, userId, supabase, 'can_view_economy');

    const { error } = await supabase
      .from('payout_lines')
      .update({ status: 'paid', paid_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .in('id', payoutLineIds)
      .eq('project_id', projectId)
      .eq('status', 'approved_unpaid');

    if (error) {
      throw new Error(`Failed to execute payouts: ${error.message}`);
    }

    return { success: true };
  }


  async getGenerateRecurring(
    projectId: string,
    userId: string,
    accessToken: string | undefined,
    days: number = 30,
  ) {
    try {
      const supabase = accessToken 
        ? await this.supabaseService.getAuthenticatedClient(accessToken)
        : this.supabaseService.getClient();

      await this.verifyProjectAccess(projectId, userId, supabase, 'can_view_economy');

      const { data: configs, error: configError } = await supabase
        .from('member_payout_configs')
        .select('*')
        .eq('project_id', projectId)
        .eq('payout_type', 'recurring');

      if (configError) {
        return { upcoming: [] };
      }

      if (!configs || configs.length === 0) {
        return { upcoming: [] };
      }

      const memberIds = configs.map((c: any) => c.member_id);
      const { data: members } = await supabase
        .from('project_members')
        .select('id, user_id, joined_at')
        .in('id', memberIds);

      const userIds = members?.map((m: any) => m.user_id).filter(Boolean) || [];
      const { data: users } = userIds.length > 0
        ? await supabase
            .from('users')
            .select('id, email, full_name, avatar_url')
            .in('id', userIds)
        : { data: [] };

      const memberMap = new Map(members?.map((m: any) => [m.id, m]) || []);
      const userMap = new Map(users?.map((u: any) => [u.id, u]) || []);

      const now = new Date();
      const cutoff = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
      const upcoming: any[] = [];

      configs.forEach((config: any) => {
        if (!config.frequency || config.amount <= 0) return;

        const member = memberMap.get(config.member_id);
        const user = member ? userMap.get(member.user_id) : null;
        
        if (!user) return;

        let nextDate = new Date(now);
        if (config.next_payment_date) {
          nextDate = new Date(config.next_payment_date);
        } else {
          switch (config.frequency) {
            case 'weekly':
              nextDate.setDate(nextDate.getDate() + 7);
              break;
            case 'biweekly':
              nextDate.setDate(nextDate.getDate() + 14);
              break;
            case 'monthly':
              nextDate.setMonth(nextDate.getMonth() + 1);
              break;
          }
        }

        if (nextDate <= cutoff) {
          const periodStart = new Date(nextDate);
          const periodEnd = new Date(nextDate);
          
          switch (config.frequency) {
            case 'weekly':
              periodEnd.setDate(periodEnd.getDate() + 7);
              break;
            case 'biweekly':
              periodEnd.setDate(periodEnd.getDate() + 14);
              break;
            case 'monthly':
              periodEnd.setMonth(periodEnd.getMonth() + 1);
              break;
          }

          let estimatedAmount = config.amount;
          let isProrated = false;

          if (member?.joined_at) {
            const joinedAt = new Date(member.joined_at);
            if (joinedAt > periodStart) {
              const daysInPeriod = (periodEnd.getTime() - periodStart.getTime()) / (1000 * 60 * 60 * 24);
              const daysWorked = (periodEnd.getTime() - joinedAt.getTime()) / (1000 * 60 * 60 * 24);
              if (daysWorked > 0 && daysInPeriod > 0) {
                estimatedAmount = config.amount * (daysWorked / daysInPeriod);
                isProrated = true;
              }
            }
          }

          upcoming.push({
            memberId: config.member_id,
            userId: member?.user_id,
            userName: user.full_name,
            userEmail: user.email,
            userAvatar: user.avatar_url,
            nextPayout: {
              date: nextDate.toISOString(),
              periodStart: periodStart.toISOString(),
              periodEnd: periodEnd.toISOString(),
            },
            estimatedAmount,
            isProrated,
            frequency: config.frequency,
          });
        }
      });

      upcoming.sort((a, b) => new Date(a.nextPayout.date).getTime() - new Date(b.nextPayout.date).getTime());

      return { upcoming };
    } catch {
      return { upcoming: [] };
    }
  }


  async postGenerateRecurring(
    projectId: string,
    userId: string,
    accessToken: string | undefined,
  ) {
    const supabase = accessToken 
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    await this.verifyProjectAccess(projectId, userId, supabase, 'can_view_economy');

      const { data: configs, error: configError } = await supabase
        .from('member_payout_configs')
        .select('*')
        .eq('project_id', projectId)
        .eq('payout_type', 'recurring');

      if (configError) {
        throw new Error(`Failed to fetch payout configs: ${configError.message}`);
      }

      if (!configs || configs.length === 0) {
        return { generated: 0, message: 'No recurring configs found' };
      }

      const memberIds = configs.map((c: any) => c.member_id);
      const { data: members } = await supabase
        .from('project_members')
        .select('id, user_id, joined_at')
        .in('id', memberIds);

      const userIds = members?.map((m: any) => m.user_id).filter(Boolean) || [];
      const { data: users } = userIds.length > 0
        ? await supabase
            .from('users')
            .select('id, email, full_name')
            .in('id', userIds)
        : { data: [] };

      const memberMap = new Map(members?.map((m: any) => [m.id, m]) || []);
      const userMap = new Map(users?.map((u: any) => [u.id, u]) || []);

      const now = new Date();
      let generated = 0;

      for (const config of configs) {
        if (!config.frequency || config.amount <= 0) continue;

        const member = memberMap.get(config.member_id);
        const user = member ? userMap.get(member.user_id) : null;
        if (!user) continue;

        let nextDate = config.next_payment_date ? new Date(config.next_payment_date) : null;
        if (!nextDate) {
          nextDate = new Date(now);
          switch (config.frequency) {
            case 'weekly':
              nextDate.setDate(nextDate.getDate() + 7);
              break;
            case 'biweekly':
              nextDate.setDate(nextDate.getDate() + 14);
              break;
            case 'monthly':
              nextDate.setMonth(nextDate.getMonth() + 1);
              break;
          }
        }

        if (nextDate > now) continue;

        const periodStart = new Date(nextDate);
        const periodEnd = new Date(nextDate);
        switch (config.frequency) {
          case 'weekly':
            periodEnd.setDate(periodEnd.getDate() + 7);
            break;
          case 'biweekly':
            periodEnd.setDate(periodEnd.getDate() + 14);
            break;
          case 'monthly':
            periodEnd.setMonth(periodEnd.getMonth() + 1);
            break;
        }

        let amount = config.amount;
        const metadata: any = {
          payout_type: 'recurring',
          period_start: periodStart.toISOString(),
          period_end: periodEnd.toISOString(),
          frequency: config.frequency,
          base_amount: config.amount,
        };

        if (member?.joined_at) {
          const joinedAt = new Date(member.joined_at);
          if (joinedAt > periodStart) {
            const daysInPeriod = (periodEnd.getTime() - periodStart.getTime()) / (1000 * 60 * 60 * 24);
            const daysWorked = (periodEnd.getTime() - joinedAt.getTime()) / (1000 * 60 * 60 * 24);
            if (daysWorked > 0 && daysInPeriod > 0) {
              amount = config.amount * (daysWorked / daysInPeriod);
              metadata.is_prorated = true;
              metadata.proration_factor = daysWorked / daysInPeriod;
              metadata.days_worked = daysWorked;
              metadata.days_in_period = daysInPeriod;
            }
          }
        }

        const { error: insertError } = await supabase
          .from('payout_lines')
          .insert({
            project_id: projectId,
            video_id: null,
            contributor_id: null,
            freelancer_user_id: member.user_id,
            video_title: null,
            freelancer_email: user.email,
            freelancer_name: user.full_name,
            amount,
            currency: config.currency || 'USD',
            rate_source: 'profile',
            payment_profile_id: null,
            status: 'pending_approval',
            needs_rate: false,
            metadata,
            created_at: new Date().toISOString(),
          });

        if (!insertError) {
          generated++;

          let newNextDate = new Date(periodEnd);
          switch (config.frequency) {
            case 'weekly':
              newNextDate.setDate(newNextDate.getDate() + 7);
              break;
            case 'biweekly':
              newNextDate.setDate(newNextDate.getDate() + 14);
              break;
            case 'monthly':
              newNextDate.setMonth(newNextDate.getMonth() + 1);
              break;
          }

          await supabase
            .from('member_payout_configs')
            .update({ next_payment_date: newNextDate.toISOString() })
            .eq('id', config.id);
        }
      }

      return { generated, message: `Generated ${generated} payout line(s)` };
  }


  private async verifyProjectAccess(
    projectId: string,
    userId: string,
    supabase: any,
    ...permissions: string[]
  ) {
    const { data: project, error: projectError } = await supabase
      .from('projects')
      .select('user_id')
      .eq('id', projectId)
      .single();

    if (projectError || !project) {
      throw new NotFoundException('Project not found');
    }

    const isOwner = project.user_id === userId;

    if (isOwner) {
      return;
    }

    const { data: member, error: memberError } = await supabase
      .from('project_members')
      .select('*')
      .eq('project_id', projectId)
      .eq('user_id', userId)
      .single();

    if (memberError || !member) {
      throw new ForbiddenException('You do not have access to this project');
    }

    if (permissions.length > 0) {
      const hasPermission = permissions.some(perm => member[perm] === true);
      if (!hasPermission) {
        const isAdmin = member.role === 'admin' || member.role === 'owner' || member.role_tier === 'admin';
        if (!isAdmin) {
          throw new ForbiddenException(`You do not have permission to access this resource`);
        }
      }
    }
  }
}
