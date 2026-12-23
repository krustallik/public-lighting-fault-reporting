import { describe, expect, it } from 'vitest';
import { normalizePhone } from '@/utils/phone';
import { normalizePhone as normalizePhoneOnServer } from '../../../backend/src/utils/phone';

const accepted = [
  ['+421901234567', '+421901234567'],
  ['0901234567', '+421901234567'],
  ['0901 234 567', '+421901234567'],
  ['055/685 31 12', '+421556853112'],
  ['+421 901 234 567', '+421901234567'],
  ['+421-901-234-567', '+421901234567'],
  ['(+421) 901234567', '+421901234567'],
  ['+421 (0)901 234 567', '+421901234567'],
  ['421901234567', '+421901234567'],
  ['00421901234567', '+421901234567'],
  ['+420 601 234 567', '+420601234567'],
  ['0044 20 7946 0958', '+442079460958'],
  ['+380 67 123 45 67', '+380671234567'],
  ['+1 (212) 555-0123', '+12125550123'],
  ['+36 20 123 4567', '+36201234567'],
];
const refused = ['', 'phone', '123', '601234567', '+421901abc567', '+0212345678', '+1234567', '+1234567890123456'];

describe('telephone number', () => {
  it.each(accepted)('%s is read as %s', (written, number) => {
    expect(normalizePhone(written)).toBe(number);
  });

  it.each(refused)('"%s" is refused', (written) => {
    expect(normalizePhone(written)).toBeNull();
  });

  it('means the same in the form and on the server', () => {
    for (const written of [...accepted.map(([first]) => first), ...refused]) {
      expect(normalizePhoneOnServer(written)).toBe(normalizePhone(written));
    }
  });
});
