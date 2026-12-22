import { describe, expect, it, vi } from 'vitest';
import type { Pool } from 'pg';
import {
  buildAutomaticFaultNotes,
  buildOperatorAdditionalInfo,
  FAULT_RECURRENCE_THRESHOLDS,
} from '../../src/services/faultHistory/automaticNotes.js';
import { PostgresFaultHistoryStore } from '../../src/services/faultHistory/faultHistoryStore.js';
import { FaultHistoryInputError, type FaultHistorySubmissionInput } from '../../src/services/faultHistory/types.js';

const anchor = new Date('2026-10-26T12:00:00.000Z');
const inventoryTarget = { kind: 'light-point' as const, lightPointId: 42 };

function validationStore() {
  const connect = vi.fn();
  const pool = { connect, query: vi.fn() } as unknown as Pick<Pool, 'connect' | 'query'>;
  return { store: new PostgresFaultHistoryStore(pool, () => 'inside'), connect };
}

describe('privacy-safe operator recurrence notes', () => {
  it('uses the owner-approved inclusive count thresholds and combines overlapping windows once', () => {
    expect(FAULT_RECURRENCE_THRESHOLDS).toEqual({
      recentDays: 3,
      recentMinimum: 2,
      recurringDays: 30,
      recurringMinimum: 5,
      previousDays: 7,
    });
    expect(
      buildAutomaticFaultNotes(
        {
          recentCount: 2,
          recurringCount: 5,
          latestPreviousAt: new Date('2026-10-25T12:00:00Z'),
        },
        anchor,
        inventoryTarget,
      ),
    ).toEqual([
      'Opakované hlásenia na evidovanom svietidle #42: 5 predchádzajúcich hlásení za posledných 30 dní, z toho 2 za posledné 3 dni.',
    ]);
  });

  it('omits the recent-count clause below its threshold in a recurring note', () => {
    expect(
      buildAutomaticFaultNotes(
        {
          recentCount: 1,
          recurringCount: 5,
          latestPreviousAt: null,
        },
        anchor,
        inventoryTarget,
      ),
    ).toEqual(['Opakované hlásenia na evidovanom svietidle #42: 5 predchádzajúcich hlásení za posledných 30 dní.']);
  });

  it('adds a recent-window note at two previous reports and no note below threshold', () => {
    expect(
      buildAutomaticFaultNotes({ recentCount: 2, recurringCount: 2, latestPreviousAt: null }, anchor, inventoryTarget),
    ).toEqual(['2 predchádzajúce hlásenia na evidovanom svietidle #42 za posledné 3 dni.']);
    expect(
      buildAutomaticFaultNotes({ recentCount: 1, recurringCount: 4, latestPreviousAt: null }, anchor, inventoryTarget),
    ).toEqual([]);
  });

  it('reports a previous event within seven days only when count notes do not already cover it', () => {
    expect(
      buildAutomaticFaultNotes(
        {
          recentCount: 1,
          recurringCount: 1,
          latestPreviousAt: new Date('2026-10-20T10:15:00.000Z'),
        },
        anchor,
        inventoryTarget,
      ),
    ).toEqual([
      'Posledné predchádzajúce hlásenie na evidovanom svietidle #42: 20. 10. 2026, 12:15:00 (Europe/Bratislava).',
    ]);
    expect(
      buildAutomaticFaultNotes(
        {
          recentCount: 1,
          recurringCount: 1,
          latestPreviousAt: new Date('2026-10-18T11:59:59.999Z'),
        },
        anchor,
        inventoryTarget,
      ),
    ).toEqual([]);
  });

  it('honors the database evaluated rolling seven-day boundary', () => {
    const exactBoundary = new Date(anchor.getTime() - 7 * 24 * 60 * 60 * 1000);
    expect(
      buildAutomaticFaultNotes(
        {
          recentCount: 0,
          recurringCount: 0,
          latestPreviousAt: exactBoundary,
          latestPreviousWithinDays: true,
        },
        anchor,
        inventoryTarget,
      ),
    ).toEqual([
      'Posledné predchádzajúce hlásenie na evidovanom svietidle #42: 19. 10. 2026, 14:00:00 (Europe/Bratislava).',
    ]);
    expect(
      buildAutomaticFaultNotes(
        {
          recentCount: 0,
          recurringCount: 0,
          latestPreviousAt: new Date(exactBoundary.getTime() - 1),
          latestPreviousWithinDays: false,
        },
        anchor,
        inventoryTarget,
      ),
    ).toEqual([]);
  });

  it('formats a PostgreSQL string timestamp in the operator timezone', () => {
    expect(
      buildAutomaticFaultNotes(
        {
          recentCount: 0,
          recurringCount: 0,
          latestPreviousAt: '2026-10-26T10:15:00.000Z',
        },
        anchor,
        inventoryTarget,
      ),
    ).toEqual([
      'Posledné predchádzajúce hlásenie na evidovanom svietidle #42: 26. 10. 2026, 11:15:00 (Europe/Bratislava).',
    ]);
  });

  it('uses inclusive fallback seven-day boundaries and excludes future timestamps', () => {
    const exactBoundary = new Date(anchor.getTime() - 7 * 24 * 60 * 60 * 1000);
    expect(
      buildAutomaticFaultNotes(
        {
          recentCount: 0,
          recurringCount: 0,
          latestPreviousAt: anchor,
        },
        anchor,
        inventoryTarget,
      ),
    ).toEqual([
      'Posledné predchádzajúce hlásenie na evidovanom svietidle #42: 26. 10. 2026, 13:00:00 (Europe/Bratislava).',
    ]);
    expect(
      buildAutomaticFaultNotes(
        {
          recentCount: 0,
          recurringCount: 0,
          latestPreviousAt: exactBoundary,
        },
        anchor,
        inventoryTarget,
      ),
    ).toEqual([
      'Posledné predchádzajúce hlásenie na evidovanom svietidle #42: 19. 10. 2026, 14:00:00 (Europe/Bratislava).',
    ]);
    expect(
      buildAutomaticFaultNotes(
        {
          recentCount: 0,
          recurringCount: 0,
          latestPreviousAt: new Date(exactBoundary.getTime() - 1),
        },
        anchor,
        inventoryTarget,
      ),
    ).toEqual([]);
    expect(
      buildAutomaticFaultNotes(
        {
          recentCount: 0,
          recurringCount: 0,
          latestPreviousAt: new Date(anchor.getTime() + 1),
        },
        anchor,
        inventoryTarget,
      ),
    ).toEqual([]);
    expect(
      buildAutomaticFaultNotes(
        {
          recentCount: 0,
          recurringCount: 0,
          latestPreviousAt: null,
        },
        new Date('1970-01-03T00:00:00.000Z'),
        inventoryTarget,
      ),
    ).toEqual([]);
  });

  it('keeps original description unchanged and appends only operator notes in memory', () => {
    const original = 'User wrote exactly this text.';
    const composed = buildOperatorAdditionalInfo(original, ['Synthetic recurrence note.']);
    expect(composed).toBe(`${original}\n\nAutomatické poznámky pre operátora: Synthetic recurrence note.`);
    expect(composed.startsWith(original)).toBe(true);
    expect(buildOperatorAdditionalInfo('  ', [])).toBe('');
    expect(buildOperatorAdditionalInfo(undefined, [])).toBe('');
    expect(buildOperatorAdditionalInfo(undefined, ['First fact.', 'Second fact.'])).toBe(
      'Automatické poznámky pre operátora: First fact. Second fact.',
    );
  });

  it('emits no automatic notes for an unspecified target', () => {
    const summary = { recentCount: 9, recurringCount: 9, latestPreviousAt: new Date('2026-10-26T11:00:00Z') };
    expect(buildAutomaticFaultNotes(summary, anchor)).toEqual([]);
    expect(buildOperatorAdditionalInfo('User custom description.', [])).toBe('User custom description.');
  });

  it.each([
    ['unsupported fault type', { faultTypeCode: 'UNKNOWN' }, 'invalid_fault_code'],
    ['missing lamp id', { lightPointId: undefined }, 'invalid_light_point'],
    ['zero lamp id', { lightPointId: 0 }, 'invalid_light_point'],
    ['fractional lamp id', { lightPointId: 1.5 }, 'invalid_light_point'],
    ['string lamp id', { lightPointId: '42' }, 'invalid_light_point'],
    ['malformed attempt id', { submissionAttemptId: 'predictable-attempt' }, 'invalid_submission_attempt_id'],
  ])('rejects %s before opening PostgreSQL', async (_label, overrides, code) => {
    const { store, connect } = validationStore();
    const input = { lightPointId: 42, ...overrides } as unknown as FaultHistorySubmissionInput;

    const error = await store.recordSubmission(input).catch((value: unknown) => value);
    expect(error).toBeInstanceOf(FaultHistoryInputError);
    expect(error).toMatchObject({ code });
    expect(connect).not.toHaveBeenCalled();
  });
});
