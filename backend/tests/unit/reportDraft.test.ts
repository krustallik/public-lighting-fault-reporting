import { describe, expect, it } from 'vitest';
import { readReportDraft } from '../../src/integrations/ausemio/reportDraft.js';
import { ATTEMPT_ID, REPORT_FIELDS } from '../support/reportForm.js';

/** What the multipart parser makes of the form: `properties[x]` becomes a nested object. */
function parsed(fields: Record<string, unknown>): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  const properties: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    const name = /^properties\[(.+)\]$/.exec(key)?.[1];
    if (name) properties[name] = value;
    else body[key] = value;
  }
  return { ...body, properties };
}

const read = (fields: Record<string, unknown> = {}) => readReportDraft(parsed({ ...REPORT_FIELDS, ...fields }));

describe('reading the submitted form', () => {
  it('reads every field', () => {
    expect(
      read({
        'properties[detail_decription]': 'Near a lamp.',
        'properties[typ_poruchy]': 'Q99',
        'properties[iny_druh_poruchy]': 'Other fault.',
        email: ' resident@example.test ',
        forwardingConsent: 'true',
        emailVerificationIntentId: 'intent',
        emailVerificationToken: 'token',
      }),
    ).toEqual({
      ok: true,
      draft: {
        lightPointId: 77,
        submissionAttemptId: ATTEMPT_ID,
        forwardingConsent: true,
        detailDescription: 'Near a lamp.',
        faultType: 'Q99',
        otherFaultText: 'Other fault.',
        telephone: '+421900000001',
        email: 'resident@example.test',
        locale: 'sk',
        verificationIntentId: 'intent',
        verificationToken: 'token',
      },
    });
  });

  it('leaves out what was not filled in instead of inventing a value', () => {
    const result = read({
      'properties[detail_decription]': '',
      'properties[typ_poruchy]': '',
      forwardingConsent: 'yes',
    });
    expect(result.ok && result.draft).toMatchObject({
      detailDescription: undefined,
      faultType: undefined,
      forwardingConsent: false,
    });
  });

  it.each([
    ['0901234567', '+421901234567'],
    ['+421 901 234 567', '+421901234567'],
    ['00421901234567', '+421901234567'],
    ['+421-901-234-567', '+421901234567'],
    ['(+421) 901/234 567', '+421901234567'],
    ['+421 (0)901 234 567', '+421901234567'],
    ['421901234567', '+421901234567'],
    ['055 123 45 67', '+421551234567'],
    ['+420 777 123 456', '+420777123456'],
    ['0036 30 123 4567', '+36301234567'],
    ['+1 (212) 555-0100', '+12125550100'],
  ])('understands the phone number %s', (written, sent) => {
    const result = read({ 'properties[tel_cislo]': written });
    expect(result.ok && result.draft.telephone).toBe(sent);
  });

  it('counts a line break once, however the browser sends it', () => {
    const lines = `${'d'.repeat(999)}\r\n`.repeat(2);
    expect(read({ 'properties[detail_decription]': lines })).toMatchObject({
      ok: true,
      draft: { detailDescription: `${'d'.repeat(999)}\n`.repeat(2) },
    });
  });

  it.each([
    ['another service', { 'properties[vyber_sluzby]': '16' }, /public lighting/],
    ['no attempt', { submissionAttemptId: undefined }, /unexpected field/],
    ['an invalid attempt', { submissionAttemptId: 'predictable-attempt' }, /attempt/],
    ['no lamp', { lightPointId: '' }, /lamp/],
    ['lamp zero', { lightPointId: '0' }, /lamp/],
    ['a negative lamp', { lightPointId: '-3' }, /lamp/],
    ['a fractional lamp', { lightPointId: '2.5' }, /lamp/],
    ['a lamp in exponent form', { lightPointId: '1e3' }, /lamp/],
    ['a lamp with spaces', { lightPointId: ' 77 ' }, /lamp/],
    ['a lamp with a leading zero', { lightPointId: '007' }, /lamp/],
    ['a lamp the database cannot hold', { lightPointId: '3000000000' }, /lamp/],
    ['no phone', { 'properties[tel_cislo]': '   ' }, /telephone/],
    ['a phone made of letters', { 'properties[tel_cislo]': 'abc' }, /telephone/],
    ['a phone that is too short', { 'properties[tel_cislo]': '0901234' }, /telephone/],
    ['a phone of an unknown country', { 'properties[tel_cislo]': '+0901234567' }, /telephone/],
    ['a phone with too many digits', { 'properties[tel_cislo]': '+4219001234567890' }, /telephone/],
    ['an invalid e-mail', { email: 'not-an-email' }, /e-mail/],
    ['an e-mail that is too long', { email: `${'a'.repeat(250)}@x.sk` }, /e-mail/],
    ['an unknown language', { locale: 'de' }, /language/],
    ['an unknown fault', { 'properties[typ_poruchy]': 'Q5' }, /fault type/],
    ['a fault of traffic lights', { 'properties[typ_poruchy]': 'Q20' }, /fault type/],
    ['another fault without its description', { 'properties[typ_poruchy]': 'Q99' }, /Describe/],
    [
      'another fault described by spaces',
      { 'properties[typ_poruchy]': 'Q99', 'properties[iny_druh_poruchy]': '  ' },
      /Describe/,
    ],
    ['an endless description', { 'properties[detail_decription]': 'd'.repeat(2001) }, /too long/],
    [
      'an endless description of another fault',
      { 'properties[typ_poruchy]': 'Q99', 'properties[iny_druh_poruchy]': 'd'.repeat(2001) },
      /too long/,
    ],
    [
      'other-fault text with another type',
      { 'properties[typ_poruchy]': 'Q1', 'properties[iny_druh_poruchy]': 'x' },
      /other/,
    ],
    ['a repeated field', { locale: ['sk', 'en'] }, /unexpected field/],
    ['an unknown field', { 'properties[unknown]': 'x' }, /unexpected field/],
    ['a place chosen on the map', { reportTarget: '{"kind":"custom"}' }, /unexpected field/],
    ['a location block', { 'properties[lokalizacia_blok]': 'Q10' }, /unexpected field/],
    ['a nested value', { email: { toString: 'x' } }, /unexpected field/],
  ])('refuses %s', (_case, fields, message) => {
    expect(read(fields)).toEqual({ ok: false, message: expect.stringMatching(message) });
  });
});
