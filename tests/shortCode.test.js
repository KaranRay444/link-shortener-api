const { generateShortCode, isValidCode } = require('../src/utils/shortCode');

describe('generateShortCode', () => {
  test('generates 7-character base62 codes by default', () => {
    for (let i = 0; i < 200; i += 1) {
      expect(generateShortCode()).toMatch(/^[A-Za-z0-9]{7}$/);
    }
  });

  test('honours a custom length', () => {
    expect(generateShortCode(4)).toHaveLength(4);
    expect(generateShortCode(12)).toHaveLength(12);
  });

  test('rejects lengths outside 4-32', () => {
    expect(() => generateShortCode(3)).toThrow(RangeError);
    expect(() => generateShortCode(33)).toThrow(RangeError);
    expect(() => generateShortCode(7.5)).toThrow(RangeError);
  });

  test('codes are effectively unique across many draws', () => {
    const codes = new Set();
    for (let i = 0; i < 5000; i += 1) codes.add(generateShortCode());
    // 62^7 possible codes: 5000 draws should essentially never collide.
    expect(codes.size).toBeGreaterThan(4990);
  });
});

describe('isValidCode', () => {
  test('accepts generated codes and custom aliases', () => {
    expect(isValidCode('aB3x9Qz')).toBe(true);
    expect(isValidCode('abcd')).toBe(true);
    expect(isValidCode('abc')).toBe(true);
    expect(isValidCode('launch-day')).toBe(true);
    expect(isValidCode('my_alias')).toBe(true);
  });

  test('rejects short, long and malformed values', () => {
    expect(isValidCode('ab')).toBe(false);
    expect(isValidCode('a'.repeat(33))).toBe(false);
    expect(isValidCode('-dash')).toBe(false);
    expect(isValidCode('has/slash')).toBe(false);
    expect(isValidCode('')).toBe(false);
    expect(isValidCode(undefined)).toBe(false);
    expect(isValidCode(1234567)).toBe(false);
  });
});
