import { describe, expect, it } from 'vitest';
import {
  createReportFilesSchema,
  createReportFormSchema,
  createReportFormStep1Schema,
} from '@/schemas/reportSchema';
import { getReportFormMessages } from '@/i18n/reportFormMessages';

const messages = getReportFormMessages('en');

const validForm = {
  detailDescription: '',
  faultType: 'Q',
  otherFaultText: '',
  phone: '+421901234567',
  email: 'resident@example.test',
  consent: true,
};

function fileWithSize(size: number): File {
  const file = new File(['x'], 'synthetic.bin', { type: 'application/octet-stream' });
  Object.defineProperty(file, 'size', { configurable: true, value: size });
  return file;
}

describe('city report schemas', () => {
  it('accepts a valid form and an empty description', () => {
    expect(createReportFormSchema(messages).safeParse(validForm).success).toBe(true);
  });

  it('has no locality or location-block field any more and drops them from input', () => {
    const result = createReportFormSchema(messages).safeParse({ ...validForm, locality: 'Hlavná', locationBlock: 'Q11' });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).not.toHaveProperty('locality');
      expect(result.data).not.toHaveProperty('locationBlock');
    }
  });

  it('requires a phone, a fault type, a valid email and consent', () => {
    const schema = createReportFormSchema(messages);
    expect(schema.safeParse({ ...validForm, phone: '' }).success).toBe(false);
    expect(schema.safeParse({ ...validForm, faultType: '' }).success).toBe(false);
    expect(schema.safeParse({ ...validForm, faultType: undefined }).success).toBe(false);
    expect(schema.safeParse({ ...validForm, email: 'not-an-email' }).success).toBe(false);
    expect(schema.safeParse({ ...validForm, consent: false }).success).toBe(false);
  });

  it('checks the phone and fault type on step one', () => {
    const step1 = createReportFormStep1Schema(messages);
    expect(step1.safeParse(validForm).success).toBe(true);
    expect(step1.safeParse({ ...validForm, phone: '' }).success).toBe(false);
    expect(step1.safeParse({ ...validForm, faultType: '' }).success).toBe(false);
  });

  it('requires explicit international digits and allows long free text', () => {
    const schema = createReportFormStep1Schema(messages);
    expect(schema.safeParse({ ...validForm, detailDescription: 'd'.repeat(2501) }).success).toBe(true);
    expect(schema.safeParse({ ...validForm, faultType: 'Q99', otherFaultText: 'o'.repeat(2501) }).success).toBe(true);
    expect(schema.safeParse({ ...validForm, phone: '0901234567' }).success).toBe(false);
    expect(schema.safeParse({ ...validForm, phone: '+421 901234567' }).success).toBe(false);
  });

  it.each(['Q', 'Q1', 'Q2', 'Q3', 'Q4', 'Q6', 'Q10', 'Q61', 'Q99'])('accepts the public fault code %s', (faultType) => {
    expect(createReportFormStep1Schema(messages).safeParse({ ...validForm, faultType }).success).toBe(true);
  });

  it.each(['Q5', 'Q8', 'Q20', '16', 'CSS', 'q10', 'Q 10'])('rejects the non-public fault value %s', (faultType) => {
    expect(createReportFormStep1Schema(messages).safeParse({ ...validForm, faultType }).success).toBe(false);
  });

  it('trims inputs and preserves Unicode, newlines and markup-like descriptions', () => {
    const result = createReportFormSchema(messages).safeParse({
      ...validForm,
      phone: '  +421901234567  ',
      email: '  resident@example.test  ',
      detailDescription: 'Poznámka 🟡 e\u0301\n<script>synthetic</script>',
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.phone).toBe('+421901234567');
      expect(result.data.email).toBe('resident@example.test');
      expect(result.data.detailDescription).toBe('Poznámka 🟡 e\u0301\n<script>synthetic</script>');
    }
  });

  const MIB = 1024 * 1024;

  it('allows up to five files and rejects a sixth', () => {
    const schema = createReportFilesSchema(messages);
    expect(schema.safeParse(Array.from({ length: 5 }, () => fileWithSize(1))).success).toBe(true);
    expect(schema.safeParse(Array.from({ length: 6 }, () => fileWithSize(1))).success).toBe(false);
    expect(schema.safeParse([new File([], 'empty.unknown', { type: 'application/x-synthetic' })]).success).toBe(true);
  });

  it('allows a file of exactly 10 MiB and rejects one byte more, as the server does', () => {
    const schema = createReportFilesSchema(messages);
    expect(schema.safeParse([fileWithSize(10 * MIB)]).success).toBe(true);
    const over = schema.safeParse([fileWithSize(10 * MIB + 1)]);
    expect(over.error?.issues[0]?.message).toBe('Each file must be no larger than 10 MiB');
  });

  it('allows 16 MiB of attachments together and rejects one byte more', () => {
    const schema = createReportFilesSchema(messages);
    expect(schema.safeParse([fileWithSize(10 * MIB), fileWithSize(6 * MIB)]).success).toBe(true);
    const over = schema.safeParse([fileWithSize(10 * MIB), fileWithSize(6 * MIB), fileWithSize(1)]);
    expect(over.error?.issues[0]?.message).toBe('All files together must be no larger than 16 MiB');
  });

  it.each([
    ['en', 'You can attach up to 5 files: each up to 10 MiB, 16 MiB in total.'],
    ['sk', 'Môžete priložiť najviac 5 súborov: každý do 10 MiB, spolu do 16 MiB.'],
  ] as const)('tells the resident the enforced limits (%s)', (locale, hint) => {
    expect(getReportFormMessages(locale).form.attachmentsHint).toBe(hint);
  });
});
