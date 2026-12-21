/** Operator-facing names for the AUSEMIO fault-type codes, in Slovak like the public form. */
const FAULT_TYPE_LABELS: Readonly<Record<string, string>> = {
  Q: 'Svietidlo vôbec nesvieti',
  Q1: 'Svietidlo sa rozsvieti a po určitom čase zhasne',
  Q2: 'Nesvieti celá skupina svietidiel',
  Q3: 'Poškodený stožiar',
  Q4: 'Odkryté elektrické zariadenie / kabeláž',
  Q6: 'Poškodená pätica / pätka / betónový základ',
  Q10: 'Krivý alebo nahnutý stožiar / výložník / svietidlo',
  Q61: 'Potrebný orez drevín – zarastený stožiar / rozvádzač',
  Q99: 'Iný druh poruchy',
};

export function faultTypeLabel(code: string | null): string {
  if (!code) return '—';
  return FAULT_TYPE_LABELS[code] ?? code;
}
