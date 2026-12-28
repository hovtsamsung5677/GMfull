export type EscalatorDirection = 'UP' | 'DOWN' | 'BOTH';

export interface EscalatorSchedule {
  /** ISO weekdays: 1 = Monday ... 7 = Sunday. */
  reverseDays: number[];
}

export const ESCALATOR_SCHEDULE_KEY = 'routing.escalators';
export const DEFAULT_MALL_TIMEZONE = 'Europe/Moscow';

const WEEKDAY_BY_SHORT_NAME: Record<string, number> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7,
};

export function getMallTimezone(): string {
  const configured = (process.env.MALL_TIMEZONE ?? '').trim();
  return configured || DEFAULT_MALL_TIMEZONE;
}

export function normalizeEscalatorSchedule(value: unknown): EscalatorSchedule {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { reverseDays: [] };
  }

  const rawDays = (value as { reverseDays?: unknown }).reverseDays;
  if (!Array.isArray(rawDays)) {
    return { reverseDays: [] };
  }

  const unique = new Set<number>();
  for (const day of rawDays) {
    if (typeof day === 'number' && Number.isInteger(day) && day >= 1 && day <= 7) {
      unique.add(day);
    }
  }

  return { reverseDays: [...unique].sort((a, b) => a - b) };
}

export function getIsoWeekday(date: Date, timeZone: string = getMallTimezone()): number {
  try {
    const label = new Intl.DateTimeFormat('en-US', {
      timeZone,
      weekday: 'short',
    }).format(date);
    return WEEKDAY_BY_SHORT_NAME[label] ?? localIsoWeekday(date);
  } catch {
    return localIsoWeekday(date);
  }
}

function localIsoWeekday(date: Date): number {
  const day = date.getDay();
  return day === 0 ? 7 : day;
}

export function isEscalatorReversedOn(
  date: Date,
  schedule: EscalatorSchedule,
  timeZone: string = getMallTimezone(),
): boolean {
  return schedule.reverseDays.includes(getIsoWeekday(date, timeZone));
}

export function resolveEscalatorDirection<T extends EscalatorDirection>(
  direction: T,
  reversed: boolean,
): T {
  if (!reversed || direction === 'BOTH') {
    return direction;
  }
  if (direction === 'UP') {
    return 'DOWN' as T;
  }
  if (direction === 'DOWN') {
    return 'UP' as T;
  }
  return direction;
}
