import { isValidScheduleTime, nextScheduledRun } from './schedule-time.util';

describe('schedule-time.util', () => {
  it('validates HH:mm values', () => {
    expect(isValidScheduleTime('03:00')).toBe(true);
    expect(isValidScheduleTime('23:59')).toBe(true);
    expect(isValidScheduleTime('24:00')).toBe(false);
    expect(isValidScheduleTime('3:00')).toBe(false);
  });

  it('returns next run today in Moscow time', () => {
    const now = new Date('2026-12-28T09:00:00.000Z'); // 12:00 MSK
    const next = nextScheduledRun(now, '03:00', 'Europe/Moscow');
    expect(next.toISOString()).toBe('2026-12-29T00:00:00.000Z');
  });

  it('returns next run later today when time has not passed', () => {
    const now = new Date('2026-12-28T09:00:00.000Z'); // 12:00 MSK
    const next = nextScheduledRun(now, '18:30', 'Europe/Moscow');
    expect(next.toISOString()).toBe('2026-12-28T15:30:00.000Z');
  });

  it('handles month rollover', () => {
    const now = new Date('2026-12-31T21:00:00.000Z'); // 00:00 MSK Jan 1
    const next = nextScheduledRun(now, '03:00', 'Europe/Moscow');
    expect(next.toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });
});
