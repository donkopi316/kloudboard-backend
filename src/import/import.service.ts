import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

const TRELLO_API_BASE = 'https://api.trello.com/1';
const TRELLO_AUTH_BASE = 'https://trello.com/1/authorize';

interface TrelloBoard {
  id: string;
  name: string;
  desc?: string;
  dateLastActivity?: string;
}

interface TrelloList {
  id: string;
  name: string;
  pos: number;
}

interface TrelloLabel {
  id: string;
  name: string;
  color: string;
}

interface TrelloMember {
  id: string;
  fullName: string;
  username: string;
}

interface TrelloCard {
  name: string;
  desc?: string;
  idList: string;
  idLabels: string[];
  idMembers: string[];
  due?: string;
}

interface TrelloBoardDetail {
  lists: TrelloList[];
  labels: TrelloLabel[];
  members: TrelloMember[];
}

export interface ParsedCard {
  title: string;
  description?: string;
  listName: string;
  labels: string[];
  members: string[];
  dueDate?: string;
}

export interface ParsedBoard {
  format: 'trello';
  lists: string[];
  cards: ParsedCard[];
  labels: string[];
  members: string[];
}

@Injectable()
export class ImportService {
  private readonly logger = new Logger(ImportService.name);
  private readonly trelloApiKey: string;

  constructor(private readonly config: ConfigService) {
    this.trelloApiKey = this.config.get<string>('TRELLO_API_KEY') ?? '';
  }

  getTrelloAuthUrl(returnUrl: string): string {
    if (!this.trelloApiKey) {
      throw new HttpException('Trello integration not configured', HttpStatus.INTERNAL_SERVER_ERROR);
    }

    const params = new URLSearchParams({
      expiration: '1hour',
      name: 'kloudboard',
      scope: 'read',
      response_type: 'token',
      key: this.trelloApiKey,
      callback_method: 'fragment',
      return_url: returnUrl,
    });

    return `${TRELLO_AUTH_BASE}?${params.toString()}`;
  }

  async fetchTrelloBoards(trelloToken: string) {
    const params = new URLSearchParams({
      key: this.trelloApiKey,
      token: trelloToken,
      fields: 'name,desc,dateLastActivity',
      filter: 'open',
    });

    const boards = await this.trelloFetch<TrelloBoard[]>(
      `/members/me/boards?${params}`,
      'Failed to fetch Trello boards',
    );

    return boards.map((b) => ({
      id: b.id,
      name: b.name,
      description: b.desc || undefined,
      lastActivity: b.dateLastActivity || undefined,
    }));
  }

  async fetchTrelloBoardData(trelloToken: string, boardId: string): Promise<ParsedBoard> {
    const baseParams = new URLSearchParams({
      key: this.trelloApiKey,
      token: trelloToken,
    });

    const boardParams = new URLSearchParams(baseParams);
    boardParams.set('lists', 'open');
    boardParams.set('labels', 'all');
    boardParams.set('members', 'all');
    boardParams.set('list_fields', 'name,pos');
    boardParams.set('label_fields', 'name,color');
    boardParams.set('member_fields', 'fullName,username');

    const cardParams = new URLSearchParams(baseParams);
    cardParams.set('filter', 'open');
    cardParams.set('fields', 'name,desc,idList,idLabels,idMembers,due');

    const [board, rawCards] = await Promise.all([
      this.trelloFetch<TrelloBoardDetail>(`/boards/${boardId}?${boardParams}`, 'Failed to fetch board'),
      this.trelloFetch<TrelloCard[]>(`/boards/${boardId}/cards?${cardParams}`, 'Failed to fetch cards'),
    ]);

    const listsById = new Map(board.lists.map((l) => [l.id, l.name]));
    const labelsById = new Map(
      board.labels.map((l) => [l.id, l.name || l.color || 'Unlabeled']),
    );
    const membersById = new Map(
      board.members.map((m) => [m.id, m.fullName || m.username]),
    );

    const sortedLists = [...board.lists].sort((a, b) => a.pos - b.pos);
    const lists = sortedLists.map((l) => l.name);

    const cards: ParsedCard[] = rawCards.map((card) => ({
      title: card.name || 'Untitled',
      description: card.desc || undefined,
      listName: listsById.get(card.idList) || 'Unknown',
      labels: card.idLabels.map((id) => labelsById.get(id)).filter(Boolean) as string[],
      members: card.idMembers.map((id) => membersById.get(id)).filter(Boolean) as string[],
      dueDate: card.due || undefined,
    }));

    const allLabels = [...new Set(cards.flatMap((c) => c.labels))];
    const allMembers = [...new Set(cards.flatMap((c) => c.members))];

    return { format: 'trello', lists, cards, labels: allLabels, members: allMembers };
  }

  private async trelloFetch<T>(path: string, errorMessage: string): Promise<T> {
    const res = await fetch(`${TRELLO_API_BASE}${path}`, {
      headers: { Accept: 'application/json' },
    });

    if (!res.ok) {
      const text = await res.text();
      this.logger.warn(`${errorMessage}: ${res.status} ${text}`);
      throw new HttpException(
        errorMessage,
        res.status === 401 ? HttpStatus.UNAUTHORIZED : HttpStatus.BAD_GATEWAY,
      );
    }

    return (await res.json()) as T;
  }
}
