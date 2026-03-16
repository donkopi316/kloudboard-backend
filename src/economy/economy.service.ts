import { Injectable, NotFoundException, InternalServerErrorException, ForbiddenException, BadRequestException } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { DotsService } from '../dots/dots.service';
import { NotificationsService } from '../notifications/notifications.service';
import { WalletService } from './wallet.service';

@Injectable()
export class EconomyService {
  constructor(
    private supabaseService: SupabaseService,
    private dotsService: DotsService,
    private notificationsService: NotificationsService,
    private walletService: WalletService,
  ) { }

  private static readonly CACHE_TTL_MS = 60 * 1000;
  private static readonly recurringCostsCache = new Map<string, { value: { costs: any[] }; expiresAt: number }>();
  private static readonly expensesCache = new Map<string, { value: { expenses: any[] }; expiresAt: number }>();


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
    const cacheKey = projectId;
    const cached = EconomyService.expensesCache.get(cacheKey);
    const nowTs = Date.now();
    if (cached && cached.expiresAt > nowTs) {
      return cached.value;
    }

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

    const result = { expenses: data || [] };
    EconomyService.expensesCache.set(cacheKey, {
      value: result,
      expiresAt: nowTs + EconomyService.CACHE_TTL_MS,
    });
    return result;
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
    const cacheKey = projectId;
    const cached = EconomyService.recurringCostsCache.get(cacheKey);
    const nowTs = Date.now();
    if (cached && cached.expiresAt > nowTs) {
      return cached.value;
    }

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

    const result = { costs };
    EconomyService.recurringCostsCache.set(cacheKey, {
      value: result,
      expiresAt: nowTs + EconomyService.CACHE_TTL_MS,
    });
    return result;
  }


  async getOverview(projectId: string, userId: string, accessToken?: string) {
    try {
      const supabase = accessToken
        ? await this.supabaseService.getAuthenticatedClient(accessToken)
        : this.supabaseService.getClient();
      await this.verifyProjectAccess(
        projectId,
        userId,
        supabase,
        'can_view_economy',
        'economy_view_overview',
        'economy_view_wallet',
      );

      const { data: member } = await supabase
        .from('project_members')
        .select('role, role_tier')
        .eq('project_id', projectId)
        .eq('user_id', userId)
        .single();

      const isAdmin =
        member?.role === 'admin' ||
        member?.role === 'owner' ||
        member?.role_tier === 'admin';

      // Load payout method information for the current user so the frontend
      // can display the active payout method on the "My Earnings" view.
      // Use the service client so RLS on users does not interfere, access
      // has already been verified above.
      const service = this.supabaseService.getServiceClient();
      const { data: userRow } = await service
        .from('users')
        .select('payout_method, payout_details')
        .eq('id', userId)
        .maybeSingle();

      const payoutMethod = (userRow?.payout_method as string | null) ?? null;
      const payoutDetails = (userRow?.payout_details as unknown) ?? null;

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
          // Expose payout method info at the top level as well in case
          // admin-facing UIs want to surface it later.
          ,
          payout_method: payoutMethod,
          payout_details: payoutDetails,
        };
      } else {
        return {
          view_type: 'freelancer',
          wallet: {
            // NOTE: Numeric wallet stats for freelancers are currently derived
            // on the frontend from payout lines + completed videos so these
            // values intentionally remain placeholders.
            total_earned: 0,
            pending_payouts: 0,
            completed_payouts: 0,
            available_balance: 0,
            payout_method: payoutMethod,
            payout_details: payoutDetails,
          },
        };
      }
    } catch (err) {
      // As a fallback, still try to return the payout method using the
      // service client so the UI can show it even if the overview stats
      // query fails for some reason.
      try {
        const service = this.supabaseService.getServiceClient();
        const { data: userRow } = await service
          .from('users')
          .select('payout_method, payout_details')
          .eq('id', userId)
          .maybeSingle();
        const payoutMethod = (userRow?.payout_method as string | null) ?? null;
        const payoutDetails = (userRow?.payout_details as unknown) ?? null;
        return {
          view_type: 'freelancer',
          wallet: {
            total_earned: 0,
            pending_payouts: 0,
            completed_payouts: 0,
            available_balance: 0,
            payout_method: payoutMethod,
            payout_details: payoutDetails,
          },
        };
      } catch {
        return {
          view_type: 'freelancer',
          wallet: {
            total_earned: 0,
            pending_payouts: 0,
            completed_payouts: 0,
            available_balance: 0,
          },
        };
      }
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

      // Treat any request that specifies freelancer_user_id as a "My Earnings" style wallet request.
      const isOwnWalletRequest = Boolean(freelancerUserId);

      // Debug logging – helps track why My Earnings might be empty
      // eslint-disable-next-line no-console
      console.log('[EconomyService:getPayoutLines] start', {
        projectId,
        requesterUserId: userId,
        status: status ?? null,
        freelancerUserId: freelancerUserId ?? null,
        limit,
        isOwnWalletRequest,
      });
      if (isOwnWalletRequest) {
        // For My Earnings: best-effort membership check. If it fails due to legacy data or RLS,
        // we still allow the user to see their own payout lines (they are already restricted
        // by freelancer_user_id / freelancer_email further below).
        try {
          await this.verifyProjectMembership(projectId, userId, supabase);
        } catch (err) {
          // eslint-disable-next-line no-console
          console.warn('[My Earnings] verifyProjectMembership failed, continuing anyway:', err instanceof Error ? err.message : err);
        }
      } else {
        await this.verifyProjectAccess(projectId, userId, supabase, 'can_view_economy', 'economy_view_overview', 'economy_view_wallet');
      }

      // Use service client so RLS on payout_lines does not block reading (access already verified above)
      const service = this.supabaseService.getServiceClient();

      // When loading the freelancer's own wallet, capture their email so we can match payout lines by either
      // freelancer_user_id OR freelancer_email. This makes historical/manual payouts resilient to id mismatches
      // or legacy rows that only stored email.
      let ownEmail: string | null = null;
      if (isOwnWalletRequest) {
        try {
          const { data: userRow } = await service
            .from('users')
            .select('email')
            .eq('id', userId)
            .maybeSingle();
          const rawEmail = (userRow?.email ?? null) as string | null;
          ownEmail = rawEmail ? String(rawEmail).trim().toLowerCase() : null;
        } catch {
          ownEmail = null;
        }
      }

      // When a freelancer requests their own payout lines (My Earnings), return lines from ALL projects they belong to
      let projectIdsToQuery: string[] = [projectId];

      if (isOwnWalletRequest) {
        const [membershipsRes, ownedRes] = await Promise.all([
          service.from('project_members').select('project_id').eq('user_id', userId),
          service.from('projects').select('id').eq('user_id', userId),
        ]);
        const fromMembers = (membershipsRes.data || []) as { project_id: string }[];
        const fromOwned = (ownedRes.data || []) as { id: string }[];
        const allIds = [...fromMembers.map((m) => m.project_id), ...fromOwned.map((p) => p.id)];
        if (allIds.length > 0) {
          projectIdsToQuery = [...new Set(allIds)];
        }
        this.postGenerateRecurring(projectId, userId, accessToken).catch(() => { });
        this.syncLinkSentPayoutsFromDots(projectId).catch(() => { });
      } else {
        this.postGenerateRecurring(projectId, userId, accessToken).catch(() => { });
        this.syncLinkSentPayoutsFromDots(projectId).catch(() => { });
      }

      let query = service.from('payout_lines').select('*');

      if (isOwnWalletRequest) {
        // For "My Earnings": match by user id OR email so both new and legacy/manual payouts appear.
        const orConditions: string[] = [`freelancer_user_id.eq.${freelancerUserId}`];
        if (ownEmail) {
          // Use exact email match; email is stored lowercase in fallback above.
          orConditions.push(`freelancer_email.eq.${ownEmail}`);
        }
        query = query.or(orConditions.join(','));
      } else {
        query = query.eq('project_id', projectId);
        if (freelancerUserId) {
          query = query.eq('freelancer_user_id', freelancerUserId);
        }
      }

      if (status) {
        const statusList = status.split(',').map((s: string) => s.trim()).filter(Boolean);
        if (statusList.length === 1) {
          query = query.eq('status', statusList[0]);
        } else if (statusList.length > 0) {
          query = query.in('status', statusList);
        }
      }

      const { data: rawLines, error } = await query
        .order('created_at', { ascending: false })
        .limit(isOwnWalletRequest ? limit * 2 : limit);

      if (error) {
        console.warn('[My Earnings] getPayoutLines query error:', error.message);
        return { payout_lines: [], total: 0 };
      }

      let payoutLines = rawLines;
      if (isOwnWalletRequest && Array.isArray(payoutLines) && payoutLines.length > 0) {
        // For My Earnings: show all payout lines for this freelancer across projects,
        // limited by the requested page size. We already restricted by freelancer id/email above.
        payoutLines = payoutLines.slice(0, limit);
      }

      if (isOwnWalletRequest) {
        console.log('[My Earnings] getPayoutLines:', {
          userId,
          freelancerUserId: freelancerUserId ?? null,
          ownEmail,
          projectIdsCount: projectIdsToQuery.length,
          rawLinesCount: Array.isArray(rawLines) ? rawLines.length : 0,
          afterFilterCount: Array.isArray(payoutLines) ? payoutLines.length : 0,
          firstLine: Array.isArray(payoutLines) && payoutLines[0]
            ? {
              id: (payoutLines[0] as any).id,
              project_id: (payoutLines[0] as any).project_id,
              amount: (payoutLines[0] as any).amount,
              status: (payoutLines[0] as any).status,
              freelancer_user_id: (payoutLines[0] as any).freelancer_user_id,
              freelancer_email: (payoutLines[0] as any).freelancer_email,
            }
            : null,
        });
      }

      // Backfill schedule_label and start_date for recurring lines that lack them (e.g. created before we added these fields)
      const recurringRuleByUserId = await this.getRecurringRuleByFreelancerUserId(projectId);
      for (const line of payoutLines || []) {
        const meta = line.metadata as any;
        if (meta?.payout_type === 'recurring' && line.freelancer_user_id && (!meta.schedule_label || !meta.start_date)) {
          const rule = recurringRuleByUserId.get(line.freelancer_user_id);
          if (rule) {
            const startDateStr = rule.startDate ?? rule.start_date ?? this.toUTCDateString(new Date(line.created_at));
            line.metadata = {
              ...meta,
              schedule_label: meta.schedule_label ?? this.getScheduleLabel(rule),
              start_date: meta.start_date ?? (typeof startDateStr === 'string' ? startDateStr.slice(0, 10) : this.toUTCDateString(new Date(line.created_at))),
            };
          }
        }
      }

      // Backfill freelancer_name from users when missing (so payment modal shows current profile name)
      const userIdsNeedingName = [...new Set(
        (payoutLines || [])
          .filter((l: { freelancer_user_id?: string | null; freelancer_name?: string | null }) =>
            l.freelancer_user_id && !(l.freelancer_name?.trim()))
          .map((l: { freelancer_user_id: string }) => l.freelancer_user_id),
      )];
      if (userIdsNeedingName.length > 0) {
        const { data: users } = await service
          .from('users')
          .select('id, full_name, email')
          .in('id', userIdsNeedingName);
        const userByName = new Map(
          (users || []).map((u: { id: string; full_name?: string | null; email?: string | null }) => [
            u.id,
            (u.full_name?.trim() || u.email?.split('@')[0] || null) as string | null,
          ]),
        );
        for (const line of payoutLines || []) {
          if (line.freelancer_user_id && !(line.freelancer_name?.trim())) {
            const name = userByName.get(line.freelancer_user_id);
            if (name) line.freelancer_name = name;
          }
        }
      }

      // Enrich each payout line with freelancer avatar_url for UI display
      const freelancerUserIds = [...new Set(
        (payoutLines || [])
          .filter((l: { freelancer_user_id?: string | null }) => l.freelancer_user_id)
          .map((l: { freelancer_user_id: string }) => l.freelancer_user_id),
      )];
      if (freelancerUserIds.length > 0) {
        const { data: avatarUsers } = await service
          .from('users')
          .select('id, avatar_url')
          .in('id', freelancerUserIds);
        const avatarByUserId = new Map(
          (avatarUsers || []).map((u: { id: string; avatar_url?: string | null }) => [u.id, u.avatar_url ?? null]),
        );
        for (const line of payoutLines || []) {
          if (line.freelancer_user_id) {
            line.avatar_url = avatarByUserId.get(line.freelancer_user_id) ?? null;
          }
        }
      }

      return { payout_lines: payoutLines || [], total: payoutLines?.length ?? 0 };
    } catch (err) {
      console.warn('[My Earnings] getPayoutLines error:', err instanceof Error ? err.message : err);
      return { payout_lines: [], total: 0 };
    }
  }


  async createPayoutLine(
    projectId: string,
    userId: string,
    body: { freelancer_user_id: string; amount: number; reason?: string },
    accessToken?: string,
  ) {
    const supabase = accessToken
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    await this.verifyProjectAccess(projectId, userId, supabase, 'can_view_economy');

    const { freelancer_user_id, amount, reason } = body;
    if (!freelancer_user_id) {
      throw new BadRequestException('freelancer_user_id is required');
    }
    const amountNum = Number(amount);
    if (isNaN(amountNum) || amountNum <= 0) {
      throw new BadRequestException('amount must be a positive number');
    }

    // Use service client so RLS does not block reading other project members or inserting payout_lines
    const service = this.supabaseService.getServiceClient();

    const { data: member, error: memberError } = await service
      .from('project_members')
      .select('id')
      .eq('project_id', projectId)
      .eq('user_id', freelancer_user_id)
      .maybeSingle();

    if (memberError || !member) {
      throw new BadRequestException('User is not a member of this project');
    }

    const { data: user, error: userError } = await service
      .from('users')
      .select('email, full_name')
      .eq('id', freelancer_user_id)
      .single();

    if (userError || !user) {
      throw new BadRequestException('User not found');
    }

    const now = new Date().toISOString();
    const { data: inserted, error: insertError } = await service
      .from('payout_lines')
      .insert({
        project_id: projectId,
        video_id: null,
        contributor_id: null,
        freelancer_user_id,
        video_title: reason ?? null,
        freelancer_email: user.email ?? '',
        freelancer_name: user.full_name ?? null,
        amount: amountNum,
        currency: 'USD',
        rate_source: 'override',
        payment_profile_id: null,
        status: 'pending_approval',
        needs_rate: false,
        metadata: { source: 'manual', reason: reason ?? null },
        created_at: now,
      })
      .select('id')
      .single();

    if (insertError) {
      throw new InternalServerErrorException(
        `Failed to create payout line: ${insertError.message}`,
      );
    }

    return { id: inserted.id, success: true };
  }

  /**
   * Create payout lines for contributors when a video is completed.
   * Only creates lines for contributors with amount > 0.
   */
  async createPayoutLinesForVideoCompletion(
    projectId: string,
    userId: string,
    videoId: string,
    videoTitle: string | null,
    contributors: Array<{ user_id: string; amount: number }>,
    accessToken?: string,
  ): Promise<{ payout_lines: Array<{ id: string }> }> {
    const supabase = accessToken
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    await this.verifyProjectAccess(projectId, userId, supabase, 'can_view_economy');

    const service = this.supabaseService.getServiceClient();
    const created: Array<{ id: string }> = [];

    for (const c of contributors) {
      const amountNum = Number(c.amount);
      if (!c.user_id || isNaN(amountNum) || amountNum <= 0) continue;

      const { data: member } = await service
        .from('project_members')
        .select('id')
        .eq('project_id', projectId)
        .eq('user_id', c.user_id)
        .maybeSingle();
      if (!member) continue;

      const { data: user, error: userError } = await service
        .from('users')
        .select('email, full_name')
        .eq('id', c.user_id)
        .single();
      if (userError || !user) continue;

      const now = new Date().toISOString();
      const { data: inserted, error: insertError } = await service
        .from('payout_lines')
        .insert({
          project_id: projectId,
          video_id: videoId,
          contributor_id: null,
          freelancer_user_id: c.user_id,
          video_title: videoTitle ?? null,
          freelancer_email: user.email ?? '',
          freelancer_name: user.full_name ?? null,
          amount: amountNum,
          currency: 'USD',
          rate_source: 'override',
          payment_profile_id: null,
          status: 'pending_approval',
          needs_rate: false,
          metadata: { source: 'video_completion', video_id: videoId },
          created_at: now,
        })
        .select('id')
        .single();

      if (!insertError && inserted?.id) {
        created.push({ id: inserted.id });
      }
    }

    return { payout_lines: created };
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

      // Use service client so RLS on payout_lines does not block the update (access already verified)
      const service = this.supabaseService.getServiceClient();
      const { error } = await service
        .from('payout_lines')
        .update({ status: 'approved_unpaid' })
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

    // Use service client so RLS on payout_lines does not block the update (access already verified)
    const service = this.supabaseService.getServiceClient();
    const { error } = await service
      .from('payout_lines')
      .update({ status: 'denied' })
      .in('id', payoutLineIds)
      .eq('project_id', projectId)
      .in('status', ['pending_approval', 'approved_unpaid']);

    if (error) {
      throw new Error(`Failed to deny payout lines: ${error.message}`);
    }

    return { success: true };
  }

  async deletePayoutLines(
    projectId: string,
    userId: string,
    payoutLineIds: string[],
    accessToken?: string,
  ) {
    const supabase = accessToken
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    await this.verifyProjectAccess(projectId, userId, supabase, 'can_view_economy');

    if (!payoutLineIds?.length) {
      return { success: true };
    }

    const service = this.supabaseService.getServiceClient();
    const { error } = await service
      .from('payout_lines')
      .delete()
      .in('id', payoutLineIds)
      .eq('project_id', projectId);

    if (error) {
      throw new Error(`Failed to delete payout lines: ${error.message}`);
    }

    return { success: true };
  }

  async executePayoutLines(
    projectId: string,
    userId: string,
    payoutLineIds: string[],
    accessToken?: string,
    paymentMethod: 'wallet' | 'dots' = 'dots',
  ) {
    const supabase = accessToken
      ? await this.supabaseService.getAuthenticatedClient(accessToken)
      : this.supabaseService.getClient();

    await this.verifyProjectAccess(projectId, userId, supabase, 'can_view_economy');

    if (!payoutLineIds?.length) {
      throw new BadRequestException('No payout lines selected');
    }

    const service = this.supabaseService.getServiceClient();
    const { data: lines, error: fetchError } = await service
      .from('payout_lines')
      .select('id, amount, currency, freelancer_email, freelancer_name')
      .in('id', payoutLineIds)
      .eq('project_id', projectId)
      .eq('status', 'approved_unpaid');

    if (fetchError) {
      throw new InternalServerErrorException(`Failed to load payout lines: ${fetchError.message}`);
    }

    if (!lines?.length || lines.length !== payoutLineIds.length) {
      throw new BadRequestException(
        'One or more payout lines were not found or are not in approved_unpaid status',
      );
    }

    for (const line of lines) {
      const amountCents = Math.round(Number(line.amount) * 100);
      if (amountCents <= 0) {
        throw new BadRequestException(`Payout line ${line.id} has invalid amount`);
      }
    }

    if (paymentMethod === 'wallet') {
      const linesForDebit = lines.map((l: { id: string; amount: number }) => ({
        id: l.id,
        amount_cents: Math.round(Number(l.amount) * 100),
      }));
      await this.walletService.debitForPayout(userId, linesForDebit, projectId);
      const { error: updateError } = await service
        .from('payout_lines')
        .update({ status: 'paid', initiated_by_user_id: userId })
        .in('id', payoutLineIds)
        .eq('project_id', projectId)
        .eq('status', 'approved_unpaid');
      if (updateError) {
        throw new InternalServerErrorException(`Failed to mark payouts as paid: ${updateError.message}`);
      }
      return { success: true };
    }

    const missingEmail = lines.find((l: { freelancer_email?: string | null }) => !l.freelancer_email?.trim());
    if (missingEmail) {
      throw new BadRequestException(
        `Payout line ${missingEmail.id} is missing freelancer email. Add email before paying.`,
      );
    }

    const linkResults: { lineId: string; dotsPayoutLinkId: string; url?: string | null }[] = [];

    for (const line of lines) {
      const amountCents = Math.round(Number(line.amount) * 100);
      const result = await this.dotsService.createPayoutLink({
        amountCents,
        currency: line.currency ?? 'USD',
        recipientEmail: line.freelancer_email.trim(),
        recipientFirstName: line.freelancer_name ?? undefined,
        externalId: line.id,
      });
      linkResults.push({ lineId: line.id, dotsPayoutLinkId: result.id, url: result.url ?? null });
    }

    const { error: updateError } = await service
      .from('payout_lines')
      .update({ status: 'link_sent' })
      .in('id', payoutLineIds)
      .eq('project_id', projectId)
      .eq('status', 'approved_unpaid');

    if (updateError) {
      throw new Error(`Failed to mark payouts as link_sent: ${updateError.message}`);
    }

    const { error: initiatorError } = await service
      .from('payout_lines')
      .update({ initiated_by_user_id: userId })
      .in('id', payoutLineIds)
      .eq('project_id', projectId)
      .eq('status', 'link_sent');
    if (initiatorError) {
      // eslint-disable-next-line no-console
      console.warn('Could not set initiated_by_user_id on payout lines (migration may be pending):', initiatorError.message);
    }

    for (const { lineId, dotsPayoutLinkId } of linkResults) {
      const { error: linkUpdateError } = await service
        .from('payout_lines')
        .update({ dots_payout_link_id: dotsPayoutLinkId })
        .eq('id', lineId)
        .eq('project_id', projectId);
      if (linkUpdateError) {
        // eslint-disable-next-line no-console
        console.warn(`Could not set dots_payout_link_id for ${lineId}:`, linkUpdateError.message);
      }
    }

    return {
      success: true,
      payout_links: linkResults.map((r) => ({
        lineId: r.lineId,
        url: r.url ?? null,
      })),
    };
  }

  /**
   * Sync link_sent payout lines with Dots API. For each row with dots_payout_link_id,
   * fetch status from Dots; if claimed/completed → paid; if canceled/expired → denied.
   */
  async syncLinkSentPayoutsFromDots(projectId: string): Promise<{ synced: number }> {
    const service = this.supabaseService.getServiceClient();
    const { data: rows, error } = await service
      .from('payout_lines')
      .select('id, dots_payout_link_id')
      .eq('project_id', projectId)
      .eq('status', 'link_sent')
      .not('dots_payout_link_id', 'is', null);

    if (error || !rows?.length) return { synced: 0 };

    const COMPLETED_STATUSES = ['claimed', 'completed'];
    const CANCELED_STATUSES = ['canceled', 'cancelled', 'expired'];
    let synced = 0;

    for (const row of rows) {
      const linkId = (row as { dots_payout_link_id?: string }).dots_payout_link_id;
      if (!linkId) continue;
      try {
        const { status } = await this.dotsService.getPayoutLink(linkId);
        const statusLower = status?.toLowerCase();
        if (statusLower && COMPLETED_STATUSES.includes(statusLower)) {
          const result = await this.markPayoutLinesAsPaidByDotsLinkId(linkId);
          synced += result.updated;
        } else if (statusLower && CANCELED_STATUSES.includes(statusLower)) {
          await this.markPayoutLinesAsDeniedByDotsLinkId(
            linkId,
            'Payout link canceled or expired in Dots.',
          );
        }
      } catch (e) {
        // eslint-disable-next-line no-console
        console.warn(`Sync payout link ${linkId} failed:`, e instanceof Error ? e.message : e);
      }
    }
    return { synced };
  }

  /**
   * Mark payout lines as paid when Dots reports the payout link was claimed.
   * Called from Dots webhook (e.g. payout_link.claimed) or manual sync.
   * Creates a payment_sent notification for the project owner so it appears in Inbox when Payment Confirmations is enabled.
   */
  async markPayoutLinesAsPaidByDotsLinkId(dotsPayoutLinkId: string): Promise<{ updated: number }> {
    if (!dotsPayoutLinkId?.trim()) {
      return { updated: 0 };
    }
    const service = this.supabaseService.getServiceClient();
    const linkId = dotsPayoutLinkId.trim();

    // Fetch line details before update so we can notify the user who made the payment (or project owner)
    const { data: linesBefore, error: fetchErr } = await service
      .from('payout_lines')
      .select('id, project_id, freelancer_name, amount, initiated_by_user_id')
      .eq('dots_payout_link_id', linkId)
      .eq('status', 'link_sent');

    if (fetchErr || !linesBefore?.length) {
      return { updated: 0 };
    }

    const paidAt = new Date().toISOString();
    const { data: updatedRows, error } = await service
      .from('payout_lines')
      .update({ status: 'paid', paid_at: paidAt })
      .eq('dots_payout_link_id', linkId)
      .eq('status', 'link_sent')
      .select('id');

    if (error) {
      throw new InternalServerErrorException(
        `Failed to mark payouts as paid: ${error.message}`,
      );
    }

    const updated = updatedRows?.length ?? 0;
    if (updated === 0) return { updated: 0 };

    // Notify the account that made the payment (initiated_by_user_id) or project owner so it appears in Inbox when "Payment Confirmations" is enabled
    const projectIds = [...new Set((linesBefore as { project_id: string }[]).map((l) => l.project_id))];
    const { data: projects } = await service
      .from('projects')
      .select('id, user_id')
      .in('id', projectIds);
    const ownerByProject = new Map(
      (projects || []).map((p: { id: string; user_id: string }) => [p.id, p.user_id]),
    );

    const formatAmount = (amount: number) =>
      new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(Number(amount));

    for (const line of linesBefore as { id: string; project_id: string; freelancer_name?: string | null; amount?: number; initiated_by_user_id?: string | null }[]) {
      const notifyUserId = line.initiated_by_user_id ?? ownerByProject.get(line.project_id);
      if (!notifyUserId) continue;
      const name = line.freelancer_name?.trim() || 'Recipient';
      const amountStr = formatAmount(line.amount ?? 0);
      this.notificationsService
        .createNotification({
          userId: notifyUserId,
          type: 'payment_sent',
          title: 'Payment completed',
          message: `Payment of ${amountStr} to ${name} has been completed.`,
          link: '/dashboard/economy',
          metadata: { payout_line_id: line.id },
        })
        .catch((err) =>
          console.warn('[Economy] Failed to create payment confirmation notification:', err),
        );
    }

    return { updated };
  }

  /**
   * Mark payout lines as denied when Dots reports the payout link was canceled or expired.
   * Called from syncLinkSentPayoutsFromDots when Dots status is canceled/expired.
   */
  async markPayoutLinesAsDeniedByDotsLinkId(
    dotsPayoutLinkId: string,
    reason: string,
  ): Promise<{ updated: number }> {
    if (!dotsPayoutLinkId?.trim()) {
      return { updated: 0 };
    }
    const service = this.supabaseService.getServiceClient();
    const { data, error } = await service
      .from('payout_lines')
      .update({ status: 'denied', denial_reason: reason })
      .eq('dots_payout_link_id', dotsPayoutLinkId.trim())
      .eq('status', 'link_sent')
      .select('id');

    if (error) {
      throw new InternalServerErrorException(
        `Failed to mark payouts as denied: ${error.message}`,
      );
    }
    return { updated: data?.length ?? 0 };
  }

  /**
   * Build human-readable schedule label for a recurring rule (matches frontend getScheduleDescription).
   */
  private getScheduleLabel(rule: any): string {
    const interval = rule.repeatEvery ?? 1;
    const unit = rule.repeatUnit ?? 'month';
    const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const ordinal = (n: number) => {
      const s = ['th', 'st', 'nd', 'rd'];
      const v = n % 100;
      return n + (s[(v - 20) % 10] || s[v] || s[0]);
    };
    if (unit === 'day') return interval === 1 ? 'Daily' : `Every ${interval} days`;
    if (unit === 'year') return interval === 1 ? 'Annually' : `Every ${interval} years`;
    if (unit === 'week' || rule.schedule === 'custom_weekdays' || rule.schedule === 'weekly' || rule.schedule === 'biweekly') {
      const prefix = interval === 1 ? 'Every week' : interval === 2 ? 'Every 2 weeks' : `Every ${interval} weeks`;
      return rule.weekdays?.length ? `${prefix} on ${rule.weekdays.map((d: number) => WEEKDAY_LABELS[d]).join(', ')}` : prefix;
    }
    if (unit === 'month' || rule.schedule === 'custom_month_days' || rule.schedule === 'monthly' || rule.schedule === 'semi_monthly') {
      const prefix = interval === 1 ? 'Monthly' : `Every ${interval} months`;
      if (rule.monthMode === 'nth_weekday' && rule.nthWeekday) {
        const nthLabels = ['', 'first', 'second', 'third', 'fourth', 'fifth'];
        const n = rule.nthWeekday.n;
        const w = rule.nthWeekday.weekday;
        const nth = nthLabels[n] || ordinal(n);
        const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
        return `${prefix} on the ${nth} ${days[w]}`;
      }
      return rule.monthDays?.length ? `${prefix} on the ${rule.monthDays.map((d: number) => ordinal(d)).join(', ')}` : prefix;
    }
    return 'Recurring';
  }

  /**
   * Get effective frequency from a payout_config rule (from Team > Payout tab).
   */
  private getRecurringFrequency(rule: any): 'weekly' | 'biweekly' | 'monthly' {
    if (rule.frequency === 'weekly' || rule.frequency === 'biweekly' || rule.frequency === 'monthly') {
      return rule.frequency;
    }
    const schedule = rule.schedule;
    const repeatUnit = rule.repeatUnit;
    if (schedule === 'biweekly' || (repeatUnit === 'week' && (rule.repeatEvery === 2))) return 'biweekly';
    if (schedule === 'monthly' || schedule === 'semi_monthly' || schedule === 'custom_month_days' || repeatUnit === 'month') return 'monthly';
    return 'weekly';
  }

  /**
   * Parse YYYY-MM-DD (or ISO string) to UTC midnight so "2026-02-12" is that calendar day everywhere.
   */
  private parseUTCDate(dateStr: string): Date {
    const s = String(dateStr).trim();
    const dateOnly = s.slice(0, 10);
    const parts = dateOnly.split('-').map(Number);
    if (parts.length >= 3 && !Number.isNaN(parts[0]) && !Number.isNaN(parts[1]) && !Number.isNaN(parts[2])) {
      return new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 0, 0, 0, 0));
    }
    return new Date(dateStr);
  }

  /**
   * Compute the next payout date for a recurring rule. Uses rule.next_payment_date if set,
   * otherwise derives from rule.startDate (or rule.start_date) + schedule/weekdays so the first payout can be due today.
   */
  private getNextPayoutDateForRule(rule: any): Date {
    if (rule.next_payment_date) {
      const d = new Date(rule.next_payment_date);
      d.setUTCHours(0, 0, 0, 0);
      return d;
    }
    const startRaw = rule.startDate ?? rule.start_date;
    const start = startRaw ? this.parseUTCDate(startRaw) : new Date();
    const schedule = rule.schedule;
    const weekdays = rule.weekdays && rule.weekdays.length ? rule.weekdays : [start.getUTCDay()];
    if (schedule === 'weekly' || schedule === 'custom_weekdays' || rule.repeatUnit === 'week' || rule.frequency === 'weekly') {
      let d = new Date(start);
      while (!weekdays.includes(d.getUTCDay())) {
        d.setUTCDate(d.getUTCDate() + 1);
      }
      d.setUTCHours(0, 0, 0, 0);
      return d;
    }
    if (schedule === 'biweekly') {
      let d = new Date(start);
      while (!weekdays.includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() + 1);
      d.setUTCHours(0, 0, 0, 0);
      return d;
    }
    const out = new Date(start);
    out.setUTCHours(0, 0, 0, 0);
    return out;
  }

  /** Normalize to start of day for date-only comparison. */
  private startOfDay(d: Date): Date {
    const out = new Date(d);
    out.setHours(0, 0, 0, 0);
    return out;
  }

  /** Return YYYY-MM-DD in UTC for reliable date-only comparison across timezones. */
  private toUTCDateString(d: Date): string {
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  /**
   * Add period length to a payout date (period end for next calculation).
   */
  private addPeriodToDate(date: Date, frequency: 'weekly' | 'biweekly' | 'monthly'): Date {
    const next = new Date(date);
    switch (frequency) {
      case 'weekly':
        next.setDate(next.getDate() + 7);
        break;
      case 'biweekly':
        next.setDate(next.getDate() + 14);
        break;
      case 'monthly':
        next.setMonth(next.getMonth() + 1);
        break;
    }
    return next;
  }

  /**
   * Load recurring rules from payout_config (saved by Team Members > Payout tab).
   * Returns list of { memberId, rule, frequency } for each recurring rule.
   * Uses service client so we can read configs regardless of RLS.
   */
  private async getRecurringRulesFromPayoutConfig(_supabase: any, projectId: string): Promise<Array<{ memberId: string; rule: any; frequency: 'weekly' | 'biweekly' | 'monthly' }>> {
    const service = this.supabaseService.getServiceClient();
    const { data: rows, error } = await service
      .from('payout_config')
      .select('member_id, config, configs')
      .eq('project_id', projectId);

    if (error || !rows?.length) return [];

    const out: Array<{ memberId: string; rule: any; frequency: 'weekly' | 'biweekly' | 'monthly' }> = [];
    for (const row of rows) {
      let configs = row.configs;
      if (typeof configs === 'string') {
        try {
          configs = JSON.parse(configs);
        } catch {
          configs = [];
        }
      }
      configs = Array.isArray(configs) ? configs : [];
      // Fallback: if only primary config is set (no configs array), treat it as one recurring rule
      const primary = row.config;
      if (configs.length === 0 && primary && typeof primary === 'object' && primary.type === 'recurring' && primary.amount > 0) {
        const rule = {
          ...primary,
          startDate: primary.startDate ?? primary.start_date ?? new Date().toISOString().slice(0, 10),
          weekdays: primary.weekdays ?? [new Date().getUTCDay()],
          schedule: primary.schedule ?? 'weekly',
        };
        configs = [rule];
      }
      for (const r of configs) {
        if (r.type !== 'recurring' || !r.amount || r.amount <= 0) continue;
        const frequency = this.getRecurringFrequency(r);
        out.push({ memberId: row.member_id, rule: r, frequency });
      }
    }
    return out;
  }

  /**
   * Map freelancer user_id -> recurring rule for backfilling schedule_label/start_date on payout lines.
   */
  private async getRecurringRuleByFreelancerUserId(projectId: string): Promise<Map<string, any>> {
    const recurring = await this.getRecurringRulesFromPayoutConfig(null as any, projectId);
    if (recurring.length === 0) return new Map();
    const service = this.supabaseService.getServiceClient();
    const memberIds = [...new Set(recurring.map((r) => r.memberId))];
    const { data: members } = await service
      .from('project_members')
      .select('id, user_id')
      .in('id', memberIds);
    const memberIdToUserId = new Map((members || []).map((m: any) => [m.id, m.user_id]));
    const map = new Map<string, any>();
    for (const { memberId, rule } of recurring) {
      const uid = memberIdToUserId.get(memberId);
      if (uid && !map.has(uid)) map.set(uid, rule);
    }
    return map;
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

      const recurring = await this.getRecurringRulesFromPayoutConfig(supabase, projectId);
      if (recurring.length === 0) return { upcoming: [] };

      const memberIds = [...new Set(recurring.map((r) => r.memberId))];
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

      for (const { memberId, rule, frequency } of recurring) {
        const member = memberMap.get(memberId);
        const user = member ? userMap.get(member.user_id) : null;
        if (!user) continue;

        const nextDate = this.getNextPayoutDateForRule(rule);
        if (nextDate > cutoff) continue;

        const periodStart = new Date(nextDate);
        const periodEnd = this.addPeriodToDate(periodStart, frequency);

        let estimatedAmount = Number(rule.amount);
        let isProrated = false;
        if (member?.joined_at) {
          const joinedAt = new Date(member.joined_at);
          if (joinedAt > periodStart) {
            const daysInPeriod = (periodEnd.getTime() - periodStart.getTime()) / (1000 * 60 * 60 * 24);
            const daysWorked = (periodEnd.getTime() - joinedAt.getTime()) / (1000 * 60 * 60 * 24);
            if (daysWorked > 0 && daysInPeriod > 0) {
              estimatedAmount = rule.amount * (daysWorked / daysInPeriod);
              isProrated = true;
            }
          }
        }

        upcoming.push({
          memberId,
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
          frequency,
        });
      }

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

    const service = this.supabaseService.getServiceClient();
    const { data: payoutConfigRows, error: configError } = await service
      .from('payout_config')
      .select('id, member_id, config, configs')
      .eq('project_id', projectId);

    if (configError || !payoutConfigRows?.length) {
      return { generated: 0, message: configError ? `Config fetch: ${configError.message}` : 'No recurring configs found' };
    }

    const memberIds = [...new Set(payoutConfigRows.map((r: any) => r.member_id))];
    // Use service client so RLS does not block member/user lookup (access already verified above)
    const { data: members } = await service
      .from('project_members')
      .select('id, user_id, joined_at')
      .in('id', memberIds);

    const userIds = members?.map((m: any) => m.user_id).filter(Boolean) || [];
    const { data: users } = userIds.length > 0
      ? await service
        .from('users')
        .select('id, email, full_name')
        .in('id', userIds)
      : { data: [] };

    const memberMap = new Map(members?.map((m: any) => [m.id, m]) || []);
    const userMap = new Map(users?.map((u: any) => [u.id, u]) || []);

    const now = new Date();
    let generated = 0;

    for (const row of payoutConfigRows) {
      let configs = row.configs;
      if (typeof configs === 'string') {
        try {
          configs = JSON.parse(configs);
        } catch {
          configs = [];
        }
      }
      configs = Array.isArray(configs) ? configs : [];
      const primary = row.config;
      if (configs.length === 0 && primary && typeof primary === 'object' && primary.type === 'recurring' && primary.amount > 0) {
        configs = [{
          ...primary,
          startDate: primary.startDate ?? primary.start_date ?? new Date().toISOString().slice(0, 10),
          weekdays: primary.weekdays ?? [new Date().getUTCDay()],
          schedule: primary.schedule ?? 'weekly',
        }];
      }
      const newConfigs: any[] = [];

      for (const rule of configs) {
        if (rule.type !== 'recurring' || !rule.amount || rule.amount <= 0) {
          newConfigs.push(rule);
          continue;
        }

        const frequency = this.getRecurringFrequency(rule);
        const nextDate = this.getNextPayoutDateForRule(rule);
        // Consider due if payout date is today or in the past (use UTC date to avoid timezone issues)
        const nextDateStr = this.toUTCDateString(nextDate);
        const todayStr = this.toUTCDateString(now);
        if (nextDateStr > todayStr) {
          newConfigs.push(rule);
          continue;
        }

        const member = memberMap.get(row.member_id);
        const user = member ? userMap.get(member.user_id) : null;
        if (!user) {
          newConfigs.push(rule);
          continue;
        }

        const periodStart = new Date(nextDate);
        const periodEnd = this.addPeriodToDate(periodStart, frequency);

        let amount = Number(rule.amount);
        const startDateStr = rule.startDate ?? rule.start_date ?? this.toUTCDateString(periodStart);
        const metadata: any = {
          payout_type: 'recurring',
          period_start: periodStart.toISOString(),
          period_end: periodEnd.toISOString(),
          frequency,
          base_amount: rule.amount,
          schedule_label: this.getScheduleLabel(rule),
          start_date: typeof startDateStr === 'string' ? startDateStr.slice(0, 10) : this.toUTCDateString(periodStart),
        };

        if (member?.joined_at) {
          const joinedAt = new Date(member.joined_at);
          if (joinedAt > periodStart) {
            const daysInPeriod = (periodEnd.getTime() - periodStart.getTime()) / (1000 * 60 * 60 * 24);
            const daysWorked = (periodEnd.getTime() - joinedAt.getTime()) / (1000 * 60 * 60 * 24);
            if (daysWorked > 0 && daysInPeriod > 0) {
              amount = rule.amount * (daysWorked / daysInPeriod);
              metadata.is_prorated = true;
              metadata.proration_factor = daysWorked / daysInPeriod;
              metadata.days_worked = daysWorked;
              metadata.days_in_period = daysInPeriod;
            }
          }
        }

        const { error: insertError } = await service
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
            currency: rule.currency || 'USD',
            rate_source: 'profile',
            payment_profile_id: null,
            status: 'pending_approval',
            needs_rate: false,
            metadata,
            created_at: new Date().toISOString(),
          });

        if (insertError) {
          newConfigs.push(rule);
          continue;
        }

        generated++;
        const newNextDate = this.addPeriodToDate(periodStart, frequency);
        newConfigs.push({ ...rule, next_payment_date: newNextDate.toISOString() });
      }

      const configsChanged = configs.some((c: any, i: number) => newConfigs[i]?.next_payment_date !== c?.next_payment_date);
      if (configsChanged) {
        await service
          .from('payout_config')
          .update({ configs: newConfigs, updated_at: new Date().toISOString() })
          .eq('id', row.id);
      }
    }

    return { generated, message: `Generated ${generated} payout line(s)` };
  }


  private async verifyProjectMembership(projectId: string, userId: string, supabase: any) {
    const { data: project, error: projectError } = await supabase
      .from('projects')
      .select('user_id')
      .eq('id', projectId)
      .single();

    if (projectError || !project) {
      throw new NotFoundException('Project not found');
    }

    if (project.user_id === userId) {
      return;
    }

    const { data: member, error: memberError } = await supabase
      .from('project_members')
      .select('id')
      .eq('project_id', projectId)
      .eq('user_id', userId)
      .single();

    if (memberError || !member) {
      throw new ForbiddenException('You do not have access to this project');
    }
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
      const permsObj = (member as any).permissions as Record<string, unknown> | undefined;
      const hasPermission = permissions.some(
        perm => member[perm] === true || (permsObj && permsObj[perm] === true)
      );
      if (!hasPermission) {
        const isAdmin = member.role === 'admin' || member.role === 'owner' || member.role_tier === 'admin';
        if (!isAdmin) {
          throw new ForbiddenException(`You do not have permission to access this resource`);
        }
      }
    }
  }
}
