import {
  getIsoWeekday,
  isEscalatorReversedOn,
  normalizeEscalatorSchedule,
  resolveEscalatorDirection,
} from './escalator-schedule.util';

describe('escalator schedule utilities', () => {
  it('normalizes reverseDays, dropping invalid values and duplicates', () => {
    expect(normalizeEscalatorSchedule(undefined)).toEqual({ reverseDays: [] });
    expect(normalizeEscalatorSchedule({ reverseDays: [7, 1, 1, 0, 8, '2', 3.5, 3] })).toEqual({
      reverseDays: [1, 3, 7],
    });
  });

  it('resolves weekday in the mall timezone', () => {
    // 2026-12-28 00:30 in Moscow is still Sunday 2026-12-27 in UTC.
    const date = new Date('2026-12-27T21:30:00.000Z');
    expect(getIsoWeekday(date, 'Europe/Moscow')).toBe(1);
    expect(getIsoWeekday(date, 'UTC')).toBe(7);
  });

  it('detects reversal days', () => {
    const monday = new Date('2026-12-28T09:00:00.000Z');
    expect(isEscalatorReversedOn(monday, { reverseDays: [1, 5] }, 'Europe/Moscow')).toBe(true);
    expect(isEscalatorReversedOn(monday, { reverseDays: [2] }, 'Europe/Moscow')).toBe(false);
  });

  it('flips UP/DOWN and leaves BOTH unchanged', () => {
    expect(resolveEscalatorDirection('UP', true)).toBe('DOWN');
    expect(resolveEscalatorDirection('DOWN', true)).toBe('UP');
    expect(resolveEscalatorDirection('BOTH', true)).toBe('BOTH');
    expect(resolveEscalatorDirection('UP', false)).toBe('UP');
  });
});
