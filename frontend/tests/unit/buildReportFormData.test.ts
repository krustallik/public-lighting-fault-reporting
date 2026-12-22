import { describe, expect, it } from 'vitest';
import { buildReportFormData } from '@/utils/buildReportFormData';
import type { ReportFormValues } from '@/schemas/reportSchema';

const submissionAttemptId = '4ddc41c3-ce9f-4dd4-9ec0-6c7f7b7f43cf';

const validValues: ReportFormValues = {
  detailDescription: '  Svietidlo bliká  ',
  faultType: 'Q10',
  otherFaultText: 'stale hidden value',
  phone: '+421901234567',
  email: ' resident@example.test ',
  consent: true,
};

describe('buildReportFormData for the lamp-id-only report', () => {
  it('emits the lamp id and only the agreed VO fields, in a stable order', () => {
    const data = buildReportFormData(validValues, [], 'sk', 20557, submissionAttemptId);

    expect(Array.from(data.keys())).toEqual([
      'properties[vyber_sluzby]',
      'lightPointId',
      'properties[detail_decription]',
      'properties[typ_poruchy]',
      'properties[tel_cislo]',
      'email',
      'locale',
      'submissionAttemptId',
    ]);
    expect(data.get('properties[vyber_sluzby]')).toBe('2');
    expect(data.get('lightPointId')).toBe('20557');
    expect(data.get('properties[detail_decription]')).toBe('Svietidlo bliká');
    expect(data.get('properties[typ_poruchy]')).toBe('Q10');
    expect(data.get('properties[tel_cislo]')).toBe('+421901234567');
    expect(data.get('email')).toBe('resident@example.test');
    expect(data.get('locale')).toBe('sk');
    expect(data.get('submissionAttemptId')).toBe(submissionAttemptId);
  });

  it.each([
    'properties[ulica_miesto_poruchy_lokalita]',
    'properties[lokalizacia_blok]',
    'reportTarget',
    'automaticAddress',
    'automaticAddressProof',
    'consent',
  ])('never emits the removed or non-wire key %s', (key) => {
    const data = buildReportFormData(validValues, [], 'sk', 1, submissionAttemptId);
    expect(data.has(key)).toBe(false);
  });

  it('omits an empty resident description (the backend adds the ID and coordinates itself)', () => {
    const data = buildReportFormData({ ...validValues, detailDescription: ' ' }, [], 'en', 3, submissionAttemptId);
    expect(data.has('properties[detail_decription]')).toBe(false);
    expect(data.get('locale')).toBe('en');
  });

  it('leaves out every optional field that the resident did not fill in', () => {
    const minimal = { phone: '+421901234567', email: 'resident@example.test', consent: true } as ReportFormValues;
    const data = buildReportFormData(minimal, [], 'sk', 7, submissionAttemptId);

    expect(data.has('properties[detail_decription]')).toBe(false);
    expect(data.has('properties[typ_poruchy]')).toBe(false);
    expect(data.has('properties[iny_druh_poruchy]')).toBe(false);
    expect(data.get('lightPointId')).toBe('7');
  });

  it.each([0, -3, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])(
    'refuses to build a report without a valid selected lamp id (%s)',
    (lightPointId) => {
      expect(() => buildReportFormData(validValues, [], 'sk', lightPointId, submissionAttemptId)).toThrow(
        'A report needs a selected lamp.',
      );
    },
  );

  it('preserves international phone bytes and never infers a Slovak prefix', () => {
    const data = buildReportFormData({ ...validValues, phone: '0901234567' }, [], 'en', 1, submissionAttemptId);
    expect(data.get('properties[tel_cislo]')).toBe('0901234567');
  });

  it('includes other-fault text only for selected Q99 and appends repeated files[] in order', () => {
    const first = new File(['one'], 'one.bin', { type: 'application/octet-stream' });
    const second = new File(['two'], 'two.bin', { type: 'application/octet-stream' });
    const data = buildReportFormData(
      { ...validValues, faultType: 'Q99', otherFaultText: '  Damaged cable  ' },
      [first, second],
      'en',
      1,
      submissionAttemptId,
    );

    expect(data.get('properties[typ_poruchy]')).toBe('Q99');
    expect(data.get('properties[iny_druh_poruchy]')).toBe('Damaged cable');
    expect((data.getAll('files[]') as File[]).map((file) => file.name)).toEqual(['one.bin', 'two.bin']);
  });

  it.each(['Q', 'Q1', 'Q2', 'Q3', 'Q4', 'Q6', 'Q10', 'Q61'])(
    'drops stale other-fault text for the non-Q99 code %s',
    (faultType) => {
      const data = buildReportFormData(
        { ...validValues, faultType, otherFaultText: 'stale' },
        [],
        'sk',
        1,
        submissionAttemptId,
      );
      expect(data.get('properties[typ_poruchy]')).toBe(faultType);
      expect(data.has('properties[iny_druh_poruchy]')).toBe(false);
    },
  );

  it('rejects a lamp id that is not a positive safe integer', () => {
    for (const bad of [0, -1, 1.5, Number.NaN, 2 ** 53]) {
      expect(() => buildReportFormData(validValues, [], 'sk', bad, submissionAttemptId)).toThrow(/lamp/i);
    }
  });
});
