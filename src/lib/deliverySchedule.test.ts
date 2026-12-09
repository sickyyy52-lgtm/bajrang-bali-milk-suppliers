import { describe, expect, it } from 'vitest';
import {
  addDaysIso,
  isoDayOfWeek,
  isOperatingDate,
  monthGrid,
  nextOperatingDate,
  startOfWeekIso,
  toIsoDate,
} from '@/lib/deliverySchedule';

describe('isoDayOfWeek', () => {
  it('maps dates to ISO weekdays (1 = Monday … 7 = Sunday)', () => {
    expect(isoDayOfWeek('2026-11-29')).toBe(7); // Sunday 29 Nov 2026
    expect(isoDayOfWeek('2026-11-30')).toBe(1); // Monday
    expect(isoDayOfWeek('2026-12-05')).toBe(6); // Saturday
  });
});

describe('date arithmetic', () => {
  it('addDaysIso crosses month boundaries', () => {
    expect(addDaysIso('2026-11-29', 3)).toBe('2026-12-02');
    expect(addDaysIso('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('startOfWeekIso returns the Monday of the week', () => {
    expect(startOfWeekIso('2026-11-29')).toBe('2026-11-23'); // Sunday -> previous Monday
    expect(startOfWeekIso('2026-11-23')).toBe('2026-11-23');
  });

  it('toIsoDate round-trips', () => {
    expect(toIsoDate(new Date(2026, 10, 29))).toBe('2026-11-29');
  });
});

describe('nextOperatingDate', () => {
  it('returns today when it is an operating day', () => {
    // 2026-11-30 is a Monday
    expect(nextOperatingDate('2026-11-30', [1, 2, 3, 4, 5, 6, 7])).toBe('2026-11-30');
  });

  it('skips closed days', () => {
    // Sunday 2026-11-29, closed Sundays -> Monday 2026-11-30
    expect(nextOperatingDate('2026-11-29', [1, 2, 3, 4, 5, 6])).toBe('2026-11-30');
  });

  it('treats an empty operating-day list as open every day', () => {
    expect(nextOperatingDate('2026-11-29', [])).toBe('2026-11-29');
  });

  it('isOperatingDate honors the configuration', () => {
    expect(isOperatingDate('2026-11-29', [1, 2, 3, 4, 5, 6])).toBe(false);
    expect(isOperatingDate('2026-11-29', [7])).toBe(true);
  });
});

describe('monthGrid', () => {
  it('produces a Monday-start 6-week grid containing the month', () => {
    const grid = monthGrid('2026-11');
    expect(grid).toHaveLength(6);
    for (const week of grid) expect(week).toHaveLength(7);
    expect(isoDayOfWeek(grid[0][0])).toBe(1); // first cell is a Monday
    const flat = grid.flat();
    expect(flat).toContain('2026-11-01');
    expect(flat).toContain('2026-11-30');
  });
});
