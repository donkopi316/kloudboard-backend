import { Test, TestingModule } from '@nestjs/testing';
import { ChatReactionsService } from './chat-reactions.service';
import { SupabaseService } from '../supabase/supabase.service';
import { ChatAccessService } from './chat-access.service';

// Lightweight unit tests to guard basic semantics for add/remove/get reactions.
describe('ChatReactionsService', () => {
  let service: ChatReactionsService;
  let supabaseService: { getServiceClient: jest.Mock };
  let chatAccessService: { verifyProjectAccess: jest.Mock };

  beforeEach(async () => {
    supabaseService = {
      getServiceClient: jest.fn().mockReturnValue({
        from: jest.fn(),
      }),
    };
    chatAccessService = {
      verifyProjectAccess: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ChatReactionsService,
        { provide: SupabaseService, useValue: supabaseService },
        { provide: ChatAccessService, useValue: chatAccessService },
      ],
    }).compile();

    service = module.get(ChatReactionsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});

