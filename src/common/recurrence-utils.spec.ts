import { expandRecurringSeries, type RecurrenceRule } from './recurrence-utils';

describe('recurrence-utils.expandRecurringSeries', () => {
  it('expands AFTER_OCCURRENCES with virtual ids', () => {
    const seriesId = 'series1';
    const rule: RecurrenceRule = {
      frequency: 'DAILY',
      interval: 1,
      endType: 'AFTER_OCCURRENCES',
      occurrenceCount: 3,
    };

    const startIso = '2026-03-18T09:00:00.000Z';
    const endIso = '2026-03-18T10:00:00.000Z';

    const out = expandRecurringSeries({
      seriesId,
      recurrenceRule: rule,
      startIso,
      endIso,
      horizonStart: new Date(startIso),
      horizonEnd: new Date('2026-03-25T23:59:59.999Z'),
    });

    expect(out).toHaveLength(3);
    expect(out[0].id).toBe(seriesId);
    expect(out[1].id).toBe(`${seriesId}__v2`);
    expect(out[2].id).toBe(`${seriesId}__v3`);

    expect(out[0].startIso).toBe(new Date('2026-03-18T09:00:00.000Z').toISOString());
    expect(out[1].startIso).toBe(new Date('2026-03-19T09:00:00.000Z').toISOString());
    expect(out[2].startIso).toBe(new Date('2026-03-20T09:00:00.000Z').toISOString());
  });

  it('expands WEEKLY using byWeekday', () => {
    const seriesId = 'series1';
    const rule: RecurrenceRule = {
      frequency: 'WEEKLY',
      interval: 1,
      endType: 'AFTER_OCCURRENCES',
      occurrenceCount: 4,
      byWeekday: [1, 3], // Mon, Wed
    };

    const startIso = '2026-03-18T09:00:00.000Z'; // Wed
    const endIso = '2026-03-18T10:00:00.000Z';

    const out = expandRecurringSeries({
      seriesId,
      recurrenceRule: rule,
      startIso,
      endIso,
      horizonStart: new Date('2026-03-17T00:00:00.000Z'),
      horizonEnd: new Date('2026-04-05T23:59:59.999Z'),
    });

    expect(out).toHaveLength(4);
    expect(out[0].id).toBe(seriesId);
    expect(out[1].id).toBe(`${seriesId}__v2`);
    expect(out[2].id).toBe(`${seriesId}__v3`);
    expect(out[3].id).toBe(`${seriesId}__v4`);

    expect(out.map((o) => o.startIso)).toEqual([
      new Date('2026-03-18T09:00:00.000Z').toISOString(),
      new Date('2026-03-23T09:00:00.000Z').toISOString(),
      new Date('2026-03-25T09:00:00.000Z').toISOString(),
      new Date('2026-03-30T09:00:00.000Z').toISOString(),
    ]);
  });

  it('expands MONTHLY using byMonthDay', () => {
    const seriesId = 'series1';
    const rule: RecurrenceRule = {
      frequency: 'MONTHLY',
      interval: 1,
      endType: 'AFTER_OCCURRENCES',
      occurrenceCount: 3,
      byMonthDay: [25],
    };

    const startIso = '2026-03-25T09:00:00.000Z';
    const endIso = '2026-03-25T10:00:00.000Z';

    const out = expandRecurringSeries({
      seriesId,
      recurrenceRule: rule,
      startIso,
      endIso,
      horizonStart: new Date('2026-03-01T00:00:00.000Z'),
      horizonEnd: new Date('2026-06-30T23:59:59.999Z'),
    });

    expect(out).toHaveLength(3);
    expect(out.map((o) => o.id)).toEqual([seriesId, `${seriesId}__v2`, `${seriesId}__v3`]);
    expect(out.map((o) => o.startIso)).toEqual([
      new Date('2026-03-25T09:00:00.000Z').toISOString(),
      new Date('2026-04-25T09:00:00.000Z').toISOString(),
      new Date('2026-05-25T09:00:00.000Z').toISOString(),
    ]);
  });

  it('treats ON_DATE as inclusive', () => {
    const seriesId = 'series1';
    const rule: RecurrenceRule = {
      frequency: 'DAILY',
      interval: 1,
      endType: 'ON_DATE',
      endDate: '2026-03-20',
    };

    const startIso = '2026-03-18T09:00:00.000Z';
    const endIso = '2026-03-18T10:00:00.000Z';

    const out = expandRecurringSeries({
      seriesId,
      recurrenceRule: rule,
      startIso,
      endIso,
      horizonStart: new Date(startIso),
      horizonEnd: new Date('2026-03-25T23:59:59.999Z'),
    });

    // 18, 19, 20 should appear
    expect(out.map((o) => o.startIso)).toEqual([
      new Date('2026-03-18T09:00:00.000Z').toISOString(),
      new Date('2026-03-19T09:00:00.000Z').toISOString(),
      new Date('2026-03-20T09:00:00.000Z').toISOString(),
    ]);
  });

  it('filters by horizon end', () => {
    const seriesId = 'series1';
    const rule: RecurrenceRule = {
      frequency: 'DAILY',
      interval: 1,
      endType: 'NEVER',
    };

    const startIso = '2026-03-18T09:00:00.000Z';
    const endIso = '2026-03-18T10:00:00.000Z';

    const out = expandRecurringSeries({
      seriesId,
      recurrenceRule: rule,
      startIso,
      endIso,
      horizonStart: new Date(startIso),
      horizonEnd: new Date('2026-03-19T23:59:59.999Z'),
    });

    expect(out).toHaveLength(2);
    expect(out[0].id).toBe(seriesId);
    expect(out[1].id).toBe(`${seriesId}__v2`);
  });
});

