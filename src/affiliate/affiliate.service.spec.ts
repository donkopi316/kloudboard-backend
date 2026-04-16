import { ConfigService } from '@nestjs/config';
import { AffiliateService } from './affiliate.service';
import { SupabaseService } from '../supabase/supabase.service';

describe('AffiliateService', () => {
  let service: AffiliateService;
  let configService: { get: jest.Mock };
  let supabaseService: { getServiceClient: jest.Mock };
  let fetchMock: jest.Mock;

  beforeEach(() => {
    configService = {
      get: jest.fn((key: string) => {
        if (key === 'FIRSTPROMOTER_API_KEY') return 'test-api-key';
        if (key === 'FIRSTPROMOTER_ACCOUNT_ID') return 'test-account-id';
        return undefined;
      }),
    };
    supabaseService = {
      getServiceClient: jest.fn(),
    };
    service = new AffiliateService(
      configService as unknown as ConfigService,
      supabaseService as unknown as SupabaseService,
    );

    fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  it('maps v1-style promoter payload correctly', () => {
    const mapped = (service as any).mapPromoter({
      referral_link: 'https://app.kloudboard.com?via=alice',
      visitors_count: 10,
      leads_count: 3,
      customers_count: 1,
      earnings_balance: 1200,
      default_currency: 'USD',
    });

    expect(mapped).toEqual({
      referral_link: 'https://app.kloudboard.com?via=alice',
      clicks: 10,
      signups: 3,
      customers: 1,
      commissions_total: 1200,
      currency: 'USD',
    });
  });

  it('maps v2-style promoter payload with string numbers correctly', () => {
    const mapped = (service as any).mapPromoter({
      promotions: [{ referral_link: 'https://app.kloudboard.com?via=bob' }],
      clicks_count: '10',
      signups_count: '4',
      customers_count: '2',
      commissions_total: '4500',
      default_currency: 'EUR',
    });

    expect(mapped).toEqual({
      referral_link: 'https://app.kloudboard.com?via=bob',
      clicks: 10,
      signups: 4,
      customers: 2,
      commissions_total: 4500,
      currency: 'EUR',
    });
  });

  it('extracts promoter from list payload in getAffiliateStatus', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [
          {
            referral_link: 'https://app.kloudboard.com?via=main',
            clicks_count: 10,
            signups_count: 0,
            customers_count: 0,
            commissions_total: 0,
            default_currency: 'USD',
          },
        ],
      }),
    });

    const result = await service.getAffiliateStatus('user@example.com');

    expect(result.isPromoter).toBe(true);
    expect(result.promoter?.clicks).toBe(10);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://v2.firstpromoter.com/api/v2/company/promoters?email=user%40example.com',
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({
          Authorization: 'Bearer test-api-key',
          'Account-ID': 'test-account-id',
        }),
      }),
    );
  });
});
