import { describe, expect, it } from 'vitest';
import {
  AUSEMIO_FAULT_TYPE_OTHER,
  AUSEMIO_SERVICE_VO,
} from '@/config/ausemioForm';
import { REPORT_FAULT_TYPE_CODES } from '@/config/reportFormOptions';
import { getReportFormMessages } from '@/i18n/reportFormMessages';

describe('canonical AUSEMIO service-2 VO contract', () => {
  it('fixes the product service to VO and contains exactly the public fault codes', () => {
    expect(AUSEMIO_SERVICE_VO).toBe('2');
    expect(REPORT_FAULT_TYPE_CODES).toEqual([
      'Q',
      'Q1',
      'Q2',
      'Q3',
      'Q4',
      'Q6',
      'Q10',
      'Q61',
      'Q99',
    ]);
    expect(AUSEMIO_FAULT_TYPE_OTHER).toBe('Q99');
    expect(REPORT_FAULT_TYPE_CODES).not.toContain('Q5');
    expect(REPORT_FAULT_TYPE_CODES).not.toContain('Q20');
  });

  it('does not send the location block or locality fields any more', async () => {
    const { AUSEMIO_FIELDS } = await import('@/config/ausemioForm');
    expect(Object.keys(AUSEMIO_FIELDS)).not.toContain('location');
    expect(Object.keys(AUSEMIO_FIELDS)).not.toContain('locationBlock');
    expect(Object.values(AUSEMIO_FIELDS)).toEqual([
      'properties[vyber_sluzby]',
      'properties[detail_decription]',
      'properties[typ_poruchy]',
      'properties[iny_druh_poruchy]',
      'properties[tel_cislo]',
      'files[]',
      'email',
      'locale',
    ]);
  });

  it('uses the confirmed Slovak fault and phone labels and the public option labels', () => {
    const messages = getReportFormMessages('sk');
    expect(messages.form.faultTypeLabel).toBe('Typ poruchy');
    expect(messages.form.otherFaultLabel).toBe('Iný druh poruchy');
    expect(messages.form.phoneLabel).toBe('Tel. kontakt na Vás');
    expect(messages).not.toHaveProperty('locationBlocks');
    expect(messages.faultTypes).toEqual({
      Q: 'Svietidlo vôbec nesvieti',
      Q1: 'Svietidlo sa rozsvieti a po určitom čase / niekoľkých minútach zhasne',
      Q2: 'Nesvieti celá skupina svietidiel',
      Q3: 'Poškodený stožiar',
      Q4: 'Odkryté elektrické zariadenie / kabeláž',
      Q6: 'Poškodená pätica / pätka / betónový základ',
      Q10: 'Krivý alebo nahnutý stožiar / výložník / svietidlo',
      Q61: 'Potrebný orez drevín - zarastený stožiar / rozvádzač',
      Q99: 'Iný druh poruchy',
    });
  });

  it('translates the fault options and the public stages into English', () => {
    const english = getReportFormMessages('en');
    expect(english.faultTypes.Q).toBe('Street light does not turn on');
    expect(english.faultTypes.Q99).toBe('Other type of fault');
    expect(english.map.hint).toBe('Select a street light on the map to report its fault.');
    expect(english).not.toHaveProperty('confirmation');
    expect(english.result.successTitle).toBe('LOCAL TEST / SIMULATED');
  });
});
