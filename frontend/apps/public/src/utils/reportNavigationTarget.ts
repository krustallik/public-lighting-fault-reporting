export type ReportTarget = { kind: 'light-point'; lightPointId: number };

export interface ReportNavigationState {
  reportTarget: ReportTarget;
}

export function createReportNavigationState(target: ReportTarget): ReportNavigationState {
  return { reportTarget: target };
}

/** Reads a lamp target from router state; every other (removed) target kind is rejected. */
export function readReportTarget(state: unknown): ReportTarget | null {
  if (!state || typeof state !== 'object' || !('reportTarget' in state)) {
    return null;
  }

  const target = state.reportTarget;
  if (!target || typeof target !== 'object' || !('kind' in target)) {
    return null;
  }

  if (
    target.kind === 'light-point' &&
    'lightPointId' in target &&
    typeof target.lightPointId === 'number' &&
    Number.isSafeInteger(target.lightPointId) &&
    target.lightPointId > 0
  ) {
    return { kind: 'light-point', lightPointId: target.lightPointId };
  }

  return null;
}
