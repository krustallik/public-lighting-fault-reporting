/** Notes for the operator about earlier reports of the same lamp. They are counts and times, never personal data. */
export const FAULT_RECURRENCE_THRESHOLDS = {
  recentDays: 3,
  recentMinimum: 2,
  recurringDays: 30,
  recurringMinimum: 5,
  previousDays: 7,
} as const;

export interface PreviousFaultSummary {
  recentCount: number;
  recurringCount: number;
  latestPreviousAt: Date | string | null;
  latestPreviousWithinDays?: boolean | null;
}

type HistoryTarget = { kind: 'light-point'; lightPointId: number; inventoryNumber?: string };

function formatOperatorTimestamp(value: Date): string {
  const timestamp = new Intl.DateTimeFormat('sk-SK', {
    dateStyle: 'medium',
    timeStyle: 'medium',
    timeZone: 'Europe/Bratislava',
  }).format(value);
  return `${timestamp} (Europe/Bratislava)`;
}

export function buildAutomaticFaultNotes(
  summary: PreviousFaultSummary,
  submittedAt: Date,
  target?: HistoryTarget
): string[] {
  if (target?.kind !== 'light-point') return [];
  const { recentDays, recentMinimum, recurringDays, recurringMinimum, previousDays } = FAULT_RECURRENCE_THRESHOLDS;
  const notes: string[] = [];
  const targetLabel = target.inventoryNumber
    ? `na svetelnom bode ${target.inventoryNumber}`
    : `na evidovanom svietidle #${target.lightPointId}`;
  if (summary.recurringCount >= recurringMinimum) {
    const recentClause = summary.recentCount >= recentMinimum
      ? `, z toho ${summary.recentCount} za posledné ${recentDays} dni`
      : '';
    notes.push(`Opakované hlásenia ${targetLabel}: ${summary.recurringCount} predchádzajúcich hlásení za posledných ${recurringDays} dní${recentClause}.`);
  } else if (summary.recentCount >= recentMinimum) {
    // Always 2 to 4 here (five would be a recurring note), which Slovak counts in this form.
    notes.push(`${summary.recentCount} predchádzajúce hlásenia ${targetLabel} za posledné ${recentDays} dni.`);
  } else if (summary.latestPreviousAt) {
    const latestPreviousAt = summary.latestPreviousAt instanceof Date
      ? summary.latestPreviousAt
      : new Date(summary.latestPreviousAt);
    const ageMs = submittedAt.getTime() - latestPreviousAt.getTime();
    const isWithinPreviousDays = summary.latestPreviousWithinDays ??
      (ageMs >= 0 && ageMs <= previousDays * 24 * 60 * 60 * 1000);
    if (isWithinPreviousDays) {
      notes.push(`Posledné predchádzajúce hlásenie ${targetLabel}: ${formatOperatorTimestamp(latestPreviousAt)}.`);
    }
  }
  return notes;
}

export function buildOperatorAdditionalInfo(
  originalDescription: string | undefined,
  automaticNotes: readonly string[]
): string {
  const original = originalDescription?.trim() ?? '';
  const generated = automaticNotes.length
    ? `Automatické poznámky pre operátora: ${automaticNotes.join(' ')}`
    : '';
  return [original, generated].filter(Boolean).join('\n\n');
}
