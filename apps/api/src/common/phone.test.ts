import { describe, expect, it } from 'vitest';

import { normalizePhone } from './phone.js';

describe('normalizePhone (E.164)', () => {
  it('ramène les écritures équivalentes à une seule valeur', () => {
    const forms = [
      '+221771234567',
      '+221 77 123 45 67',
      '+221-77-123-45-67',
      '00221771234567',
      '(+221) 77.123.45.67',
      '77 123 45 67',
      '771234567',
      '0771234567',
    ];
    for (const f of forms) expect(normalizePhone(f, '221')).toBe('+221771234567');
  });

  it('respecte un indicatif explicite différent de celui par défaut', () => {
    expect(normalizePhone('+225 07 12 34 56 78', '221')).toBe('+2250712345678');
  });

  it('applique l’indicatif par défaut fourni', () => {
    expect(normalizePhone('07 12 34 56 78', '225')).toBe('+225712345678');
  });

  it.each([
    '',
    '   ',
    'abc',
    '12',
    '12345',
    '1234567',
    '+0123456789',
    '+221',
    '+22177123456789012345',
    '77-abc-123',
  ])('refuse %j', raw => {
    expect(normalizePhone(raw, '221')).toBeNull();
  });

  it('est idempotent', () => {
    const once = normalizePhone('77 123 45 67', '221');
    expect(normalizePhone(once!, '221')).toBe(once);
  });
});
