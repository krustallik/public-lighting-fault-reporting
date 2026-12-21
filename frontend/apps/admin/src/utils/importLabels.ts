const ACTION_LABELS: Record<string, string> = {
  create: 'Nový bod',
  update: 'Aktualizácia',
  unchanged: 'Nezmenený',
  skip: 'Duplicita v súbore',
  error: 'Chyba',
};

const STATUS_LABELS: Record<string, string> = {
  preview: 'náhľad',
  queued: 'vo fronte',
  processing: 'spracúva sa',
  completed: 'dokončená',
  completed_with_errors: 'dokončená s chybami',
  failed: 'zlyhala',
  system_failed: 'zlyhala na serveri',
};

const OUTCOME_LABELS: Record<string, string> = {
  pending: 'Čaká na spracovanie',
  created: 'Vytvorený',
  updated: 'Upravený',
  unchanged: 'Nezmenený',
  skipped: 'Preskočený',
  failed: 'Zlyhal',
};

/** Slovak label for an import-preview row action; unknown values are shown as they are. */
export function importActionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action;
}

/** Slovak label for an import batch status; unknown values are shown as they are. */
export function importStatusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

/** Slovak label for the stored outcome of one imported row; unknown values are shown as they are. */
export function importOutcomeLabel(outcome: string): string {
  return OUTCOME_LABELS[outcome] ?? outcome;
}
