import { describe, expect, it } from 'vitest';
import { importActionLabel, importOutcomeLabel, importStatusLabel } from '@admin/utils/importLabels';

describe('import labels', () => {
  it.each([
    ['create', 'Nový bod'],
    ['update', 'Aktualizácia'],
    ['unchanged', 'Nezmenený'],
    ['skip', 'Preskočený'],
    ['error', 'Chyba'],
  ])('translates the preview action %s', (action, label) => expect(importActionLabel(action)).toBe(label));

  it.each([
    ['queued', 'vo fronte'],
    ['completed', 'dokončená'],
    ['completed_with_errors', 'dokončená s chybami'],
    ['failed', 'zlyhala'],
    ['system_failed', 'zlyhala na serveri'],
  ])('translates the batch status %s', (status, label) => expect(importStatusLabel(status)).toBe(label));

  it.each([
    ['created', 'Vytvorený'],
    ['failed', 'Zlyhal'],
    ['skipped', 'Preskočený'],
  ])('translates the row outcome %s', (outcome, label) => expect(importOutcomeLabel(outcome)).toBe(label));

  it('shows unknown values unchanged instead of hiding them', () => {
    expect(importActionLabel('mystery')).toBe('mystery');
    expect(importStatusLabel('mystery')).toBe('mystery');
    expect(importOutcomeLabel('mystery')).toBe('mystery');
  });
});
