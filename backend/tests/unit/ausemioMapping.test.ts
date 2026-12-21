import { describe, expect, it } from 'vitest';
import {
  AUSEMIO_FIELDS,
  isValidSubmitLocale,
} from '../../src/config/ausemioMapping.js';
import { isValidFaultType } from '../../src/config/ausemioFormOptions.js';

describe('canonical service-2 VO field mapping', () => {
  it('retains literal public VO field key spellings', () => {
    expect(AUSEMIO_FIELDS.service).toBe('properties[vyber_sluzby]');
    expect(AUSEMIO_FIELDS).not.toHaveProperty('location');
    expect(AUSEMIO_FIELDS).not.toHaveProperty('locationBlock');
    expect(AUSEMIO_FIELDS.detailDescription).toBe('properties[detail_decription]');
    expect(AUSEMIO_FIELDS.files).toBe('files[]');
    expect(AUSEMIO_FIELDS.email).toBe('email');
  });

  it('accepts only current public VO code sets and supported local form locales', () => {
    expect(isValidFaultType('Q')).toBe(true);
    expect(isValidFaultType('Q61')).toBe(true);
    expect(isValidFaultType('Q99')).toBe(true);
    expect(isValidFaultType('Q5')).toBe(false);
    expect(isValidFaultType('Q20')).toBe(false);
    expect(isValidSubmitLocale('sk')).toBe(true);
    expect(isValidSubmitLocale('en')).toBe(true);
    expect(isValidSubmitLocale('de')).toBe(false);
  });
});
