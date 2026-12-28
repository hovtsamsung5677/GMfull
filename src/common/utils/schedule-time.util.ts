export const DEFAULT_BACKUP_TIMEZONE = 'Europe/Moscow';
export const DEFAULT_BACKUP_TIME = '03:00';

const TIME_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidScheduleTime(value: string): boolean {
  return TIME_REGEX.test(value);
}

interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function zonedParts(date: Date, timeZone: string): ZonedParts {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const map: Record<string, number> = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== 'literal') map[part.type] = Number(part.value);
  }
  return {
    year: map.year,
    month: map.month,
    day: map.day,
    hour: map.hour,
    minute: map.minute,
    second: map.second,
  };
}

function zonedTimeToUtc(
  parts: Pick<ZonedParts, 'year' | 'month' | 'day' | 'hour' | 'minute'>,
  timeZone: string,
): Date {
  const targetAsUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, 0, 0);
  let guess = targetAsUtc;
  for (let i = 0; i < 4; i += 1) {
    const actual = zonedParts(new Date(guess), timeZone);
    const actualAsUtc = Date.UTC(
      actual.year,
      actual.month - 1,
      actual.day,
      actual.hour,
      actual.minute,
      actual.second,
      0,
    );
    const diff = targetAsUtc - actualAsUtc;
    if (diff === 0) break;
    guess += diff;
  }
  return new Date(guess);
}

function addLocalDay(parts: Pick<ZonedParts, 'year' | 'month' | 'day'>, days: number) {
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days));
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  };
}

/**
 * Returns the next UTC instant strictly after `now` matching HH:mm in the given IANA timezone.
 */
export function nextScheduledRun(now: Date, time: string, timeZone: string): Date {
  const match = TIME_REGEX.exec(time.trim());
  if (!match) {
    throw new Error(`Invalid schedule time: ${time}`);
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  const local = zonedParts(now, timeZone);
  let candidate = zonedTimeToUtc(
    { year: local.year, month: local.month, day: local.day, hour, minute },
    timeZone,
  );
  if (candidate.getTime() <= now.getTime()) {
    const nextDay = addLocalDay(local, 1);
    candidate = zonedTimeToUtc({ ...nextDay, hour, minute }, timeZone);
  }
  return candidate;
}
