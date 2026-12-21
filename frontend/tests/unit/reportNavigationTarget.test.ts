import { describe, expect, it } from 'vitest';
import {
  createReportNavigationState,
  readReportTarget,
  type ReportTarget,
} from '@/utils/reportNavigationTarget';

describe('ephemeral report target navigation state', () => {
  it('round-trips a selected lamp', () => {
    const target: ReportTarget = { kind: 'light-point', lightPointId: 42 };
    expect(readReportTarget(createReportNavigationState(target))).toEqual(target);
  });

  it.each([
    null,
    undefined,
    {},
    { reportTarget: { kind: 'light-point', lightPointId: 0 } },
    { reportTarget: { kind: 'light-point', lightPointId: 1.5 } },
    { reportTarget: { kind: 'light-point', lightPointId: '7' } },
    { reportTarget: { kind: 'light-point', lightPointId: 2 ** 53 } },
    { reportTarget: { kind: 'unexpected', lightPointId: 7 } },
  ])('rejects malformed navigation state %j', (state) => {
    expect(readReportTarget(state)).toBeNull();
  });

  it.each([
    { reportTarget: { kind: 'custom', latitude: 48.7, longitude: 21.25 } },
    { reportTarget: { kind: 'device', latitude: 48.7, longitude: 21.25 } },
    { reportTarget: { kind: 'manual' } },
  ])('no longer accepts the removed arbitrary-point target %j', (state) => {
    expect(readReportTarget(state)).toBeNull();
  });

  it('does not put anything in a URL', () => {
    expect(JSON.stringify(createReportNavigationState({ kind: 'light-point', lightPointId: 9 }))).not.toContain('lat=');
  });
});
