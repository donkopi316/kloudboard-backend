export type RecurrenceFrequency = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
export type RecurrenceEndType = 'NEVER' | 'ON_DATE' | 'AFTER_OCCURRENCES';

export interface RecurrenceRule {
  frequency: RecurrenceFrequency;
  interval: number; // number of units per step (e.g. every 2 weeks)
  endType: RecurrenceEndType;
  endDate?: string; // YYYY-MM-DD (date-only) in UTC
  occurrenceCount?: number; // total occurrences including the first one

  // Frequency-specific constraints (simplified RRULE-like model)
  byWeekday?: number[]; // 0 = Sun ... 6 = Sat (for WEEKLY)
  byMonthDay?: number[]; // 1..31 (for MONTHLY)
}

export interface RecurrenceExpansionParams {
  seriesId: string;
  recurrenceRule: RecurrenceRule;
  startIso: string;
  endIso: string;
  horizonStart?: Date;
  horizonEnd?: Date;
  maxOccurrences?: number;
}

export interface ExpandedOccurrence {
  id: string;
  occurrenceNumber: number; // 1-based
  startIso: string;
  endIso: string;
  _virtual: boolean;
  _parentId: string;
}

export function makeVirtualId(seriesId: string, occurrenceNumber: number) {
  return `${seriesId}__v${occurrenceNumber}`;
}

export function parseSeriesIdFromVirtualId(id: string): string {
  const parts = id.split('__v');
  return parts[0] || id;
}

function toISODateUTC(d: Date) {
  return d.toISOString().slice(0, 10);
}

function uniqSorted(nums: number[]) {
  return Array.from(new Set(nums)).sort((a, b) => a - b);
}

function setUtcTimeFromParts(utcDateMidnight: Date, parts: { h: number; m: number; s: number; ms: number }) {
  return new Date(
    Date.UTC(
      utcDateMidnight.getUTCFullYear(),
      utcDateMidnight.getUTCMonth(),
      utcDateMidnight.getUTCDate(),
      parts.h,
      parts.m,
      parts.s,
      parts.ms,
    ),
  );
}

export function expandRecurringSeries(params: RecurrenceExpansionParams): ExpandedOccurrence[] {
  const {
    seriesId,
    recurrenceRule,
    startIso,
    endIso,
    maxOccurrences = 600,
    horizonStart,
    horizonEnd,
  } = params;

  const rule: RecurrenceRule = {
    ...recurrenceRule,
    interval: recurrenceRule.interval ?? 1,
    endType: recurrenceRule.endType ?? 'NEVER',
  };

  const start = new Date(startIso);
  const end = new Date(endIso);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return [];

  const durationMs = end.getTime() - start.getTime();
  if (durationMs < 0) return [];

  const now = new Date();
  const hs = horizonStart ?? new Date(now.getTime() - 6 * 30 * 24 * 60 * 60 * 1000);
  const he = horizonEnd ?? new Date(now.getTime() + 12 * 30 * 24 * 60 * 60 * 1000);

  const endDateStr =
    rule.endType === 'ON_DATE' && rule.endDate && typeof rule.endDate === 'string'
      ? rule.endDate
      : null;

  const occurrenceLimit =
    rule.endType === 'AFTER_OCCURRENCES' ? (rule.occurrenceCount ?? null) : null;

  const timeParts = {
    h: start.getUTCHours(),
    m: start.getUTCMinutes(),
    s: start.getUTCSeconds(),
    ms: start.getUTCMilliseconds(),
  };

  const out: ExpandedOccurrence[] = [];
  let occurrenceNumber = 0;

  const maybePush = (candidateStart: Date) => {
    const candidateDateStr = toISODateUTC(candidateStart);

    if (endDateStr && candidateDateStr > endDateStr) return { stop: true };

    occurrenceNumber += 1;
    if (occurrenceLimit != null && occurrenceNumber > occurrenceLimit) return { stop: true };

    if (candidateStart.getTime() >= hs.getTime() && candidateStart.getTime() <= he.getTime()) {
      const id = occurrenceNumber === 1 ? seriesId : makeVirtualId(seriesId, occurrenceNumber);
      const endIsoOut = new Date(candidateStart.getTime() + durationMs).toISOString();
      out.push({
        id,
        occurrenceNumber,
        startIso: candidateStart.toISOString(),
        endIso: endIsoOut,
        _virtual: occurrenceNumber !== 1,
        _parentId: seriesId,
      });
    }

    if (occurrenceNumber >= maxOccurrences) return { stop: true };
    return { stop: false };
  };

  if (rule.frequency === 'DAILY') {
    const stepMs = Math.max(1, rule.interval) * 24 * 60 * 60 * 1000;
    for (
      let t = start.getTime();
      t <= he.getTime() && occurrenceNumber < maxOccurrences;
      t += stepMs
    ) {
      const candidateStart = new Date(t);
      if (candidateStart.getTime() < start.getTime()) continue;
      const res = maybePush(candidateStart);
      if (res.stop) break;
    }
  } else if (rule.frequency === 'WEEKLY') {
    const byWeekdayRaw = Array.isArray(rule.byWeekday) ? rule.byWeekday : [];
    const defaultWeekday = start.getUTCDay();
    const byWeekday = uniqSorted(
      byWeekdayRaw.length ? byWeekdayRaw.concat([defaultWeekday]) : [defaultWeekday],
    ).filter((d) => d >= 0 && d <= 6);

    const weekStartUtcMidnight = new Date(
      Date.UTC(
        start.getUTCFullYear(),
        start.getUTCMonth(),
        start.getUTCDate() - start.getUTCDay(),
        0,
        0,
        0,
        0,
      ),
    );

    const intervalWeeks = Math.max(1, rule.interval);
    let cycle = 0;
    while (cycle < 20000) {
      const cycleWeekStart = new Date(weekStartUtcMidnight.getTime() + cycle * intervalWeeks * 7 * 24 * 60 * 60 * 1000);
      if (cycleWeekStart.getTime() > he.getTime()) break;

      for (const weekday of byWeekday) {
        const dayMidnight = new Date(cycleWeekStart.getTime() + weekday * 24 * 60 * 60 * 1000);
        const candidateStart = setUtcTimeFromParts(dayMidnight, timeParts);

        if (candidateStart.getTime() < start.getTime()) continue;

        const res = maybePush(candidateStart);
        if (res.stop) return out;

        // If we've passed horizon, since weekdays are sorted, no need to check further weekdays in this cycle.
        if (candidateStart.getTime() > he.getTime()) break;
      }

      // If endType depends on date, maybePush would have stopped already.
      cycle += 1;
    }
  } else if (rule.frequency === 'MONTHLY') {
    const byMonthDayRaw = Array.isArray(rule.byMonthDay) ? rule.byMonthDay : [];
    const defaultMonthDay = start.getUTCDate();
    const byMonthDay = uniqSorted(
      byMonthDayRaw.length ? byMonthDayRaw.concat([defaultMonthDay]) : [defaultMonthDay],
    ).filter((d) => d >= 1 && d <= 31);

    const startMonthIndex = start.getUTCFullYear() * 12 + start.getUTCMonth();
    const intervalMonths = Math.max(1, rule.interval);

    for (let cycle = 0; cycle < 20000; cycle += 1) {
      const monthIndex = startMonthIndex + cycle * intervalMonths;
      const year = Math.floor(monthIndex / 12);
      const month = monthIndex % 12;

      // Early stop if the first possible candidate in this month is beyond horizonEnd.
      const minDay = byMonthDay[0];
      const minCandidate = new Date(Date.UTC(year, month, minDay, timeParts.h, timeParts.m, timeParts.s, timeParts.ms));
      if (minCandidate.getTime() > he.getTime()) break;

      for (const dayOfMonth of byMonthDay) {
        // Construct and validate so JS doesn't roll into the next month for invalid days (e.g. 31 in Feb).
        const candidate = new Date(Date.UTC(year, month, dayOfMonth, timeParts.h, timeParts.m, timeParts.s, timeParts.ms));
        if (candidate.getUTCMonth() !== month || candidate.getUTCDate() !== dayOfMonth) continue;

        if (candidate.getTime() < start.getTime()) continue;

        const res = maybePush(candidate);
        if (res.stop) return out;

        if (candidate.getTime() > he.getTime()) break;
      }
    }
  } else if (rule.frequency === 'YEARLY') {
    const month = start.getUTCMonth();
    const day = start.getUTCDate();
    const intervalYears = Math.max(1, rule.interval);
    const startYear = start.getUTCFullYear();

    for (let cycle = 0; cycle < 20000; cycle += 1) {
      const year = startYear + cycle * intervalYears;
      const candidate = new Date(Date.UTC(year, month, day, timeParts.h, timeParts.m, timeParts.s, timeParts.ms));
      if (candidate.getUTCMonth() !== month || candidate.getUTCDate() !== day) continue;
      if (candidate.getTime() < start.getTime()) continue;
      if (candidate.getTime() > he.getTime()) break;

      const res = maybePush(candidate);
      if (res.stop) return out;
    }
  }

  return out;
}

