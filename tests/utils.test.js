const { MIN_PASSWORD_LENGTH, validateEmail } = require('../lib/utils');

describe('validateEmail', () => {
  it('accepts a properly formatted email', () => {
    expect(validateEmail('user@example.com')).toBe(true);
  });

  it('rejects malformed emails', () => {
    expect(validateEmail('no-at-sign')).toBe(false);
    expect(validateEmail('missingdomain@')).toBe(false);
    expect(validateEmail('')).toBe(false);
    expect(validateEmail(null)).toBe(false);
  });
});

describe('MIN_PASSWORD_LENGTH', () => {
  it('stays at six characters for the current policy', () => {
    expect(MIN_PASSWORD_LENGTH).toBe(6);
  });
});
