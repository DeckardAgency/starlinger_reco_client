import { PASSWORD_MIN_LENGTH, PASSWORD_RULES_HINT, apiErrorMessage, validatePassword } from './password-policy';

describe('password policy', () => {
  it('accepts a password with 8+ characters, upper case, lower case and a digit', () => {
    expect(validatePassword('Abcdefg1')).toBeNull();
  });

  it('rejects short passwords', () => {
    expect(validatePassword('Abc1')).toContain('at least 8 characters');
    expect(validatePassword('')).toContain('at least 8 characters');
    expect(validatePassword(null)).toContain('at least 8 characters');
  });

  it('rejects passwords missing an uppercase letter, a lowercase letter or a digit', () => {
    for (const pw of ['abcdefg1', 'ABCDEFG1', 'Abcdefgh']) {
      expect(validatePassword(pw)).toContain('uppercase letter');
    }
  });
});

describe('password policy boundaries', () => {
  it('requires exactly eight characters as the minimum', () => {
    expect(PASSWORD_MIN_LENGTH).toBe(8);
    expect(validatePassword('Abcdef1')).toBe('The password must be at least 8 characters long.');
    expect(validatePassword('Abcdef12')).toBeNull();
    expect(validatePassword(undefined)).toBe('The password must be at least 8 characters long.');
  });

  it('reports the length before the character classes', () => {
    expect(validatePassword('abc')).toContain('at least 8 characters');
  });

  it('accepts special characters and long passwords but does not require them', () => {
    expect(validatePassword('Correct-Horse-Battery-9!')).toBeNull();
    expect(validatePassword('lowercase-only-9!')).toBe('The password must contain an uppercase letter, a lowercase letter and a number.');
  });

  it('does not count non-ASCII letters or symbols as the required classes', () => {
    expect(validatePassword('ÄÖÜäöü123')).toContain('uppercase letter');
    expect(validatePassword('ABCDEFG!a')).toContain('uppercase letter');
  });

  it('describes the same rules in the hint shown next to the field', () => {
    expect(PASSWORD_RULES_HINT).toBe('At least 8 characters, with an uppercase letter, a lowercase letter and a number.');
  });
});

describe('apiErrorMessage', () => {
  it('lists details before violations and skips entries without a message', () => {
    const err = {
      error: {
        details: ['First.', '', 7],
        violations: [{ message: 'Second.' }, { propertyPath: 'x' }, null]
      }
    };
    expect(apiErrorMessage(err, 'Fallback')).toBe('First. Second.');
  });

  it('prefers error over detail, and reads description and message as a last resort', () => {
    expect(apiErrorMessage({ error: { error: 'E', detail: 'D' } }, 'Fallback')).toBe('E');
    expect(apiErrorMessage({ error: { 'hydra:description': 'H' } }, 'Fallback')).toBe('H');
    expect(apiErrorMessage({ error: { description: 'Desc' } }, 'Fallback')).toBe('Desc');
    expect(apiErrorMessage({ error: { message: 'M' } }, 'Fallback')).toBe('M');
    expect(apiErrorMessage({ error: { error: '   ', detail: '' } }, 'Fallback')).toBe('Fallback');
    expect(apiErrorMessage(null, 'Fallback')).toBe('Fallback');
  });

  const fallback = 'Fallback';

  it('joins API Platform violations', () => {
    const err = { status: 422, error: { violations: [{ propertyPath: 'plainPassword', message: 'Too weak.' }] } };
    expect(apiErrorMessage(err, fallback)).toBe('Too weak.');
  });

  it('joins the auth controllers\' details list, else uses error / detail', () => {
    expect(apiErrorMessage({ error: { error: 'Invalid', details: ['One.', 'Two.'] } }, fallback)).toBe('One. Two.');
    expect(apiErrorMessage({ error: { error: 'Invalid' } }, fallback)).toBe('Invalid');
    expect(apiErrorMessage({ error: { detail: 'Denied' } }, fallback)).toBe('Denied');
  });

  it('falls back when the body carries no message', () => {
    expect(apiErrorMessage({ status: 0, error: null }, fallback)).toBe(fallback);
    expect(apiErrorMessage({ error: 'plain text' }, fallback)).toBe(fallback);
    expect(apiErrorMessage(undefined, fallback)).toBe(fallback);
  });
});
