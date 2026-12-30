const { validateUrl, ValidationError } = require('../src/utils/validateUrl');

describe('validateUrl', () => {
  test('accepts http and https URLs and normalizes them', () => {
    expect(validateUrl('https://example.com/page?x=1')).toBe(
      'https://example.com/page?x=1'
    );
    expect(validateUrl('http://example.com')).toBe('http://example.com/');
    expect(validateUrl('  https://example.com/a  ')).toBe('https://example.com/a');
  });

  test('rejects a missing or empty url', () => {
    for (const input of [undefined, null, '', '   ', 42, {}]) {
      expect(() => validateUrl(input)).toThrow(ValidationError);
    }
  });

  test('rejects URLs without a scheme', () => {
    expect(() => validateUrl('example.com/page')).toThrow(ValidationError);
    expect(() => validateUrl('www.example.com')).toThrow(ValidationError);
  });

  test('rejects non-http schemes', () => {
    for (const input of [
      'javascript:alert(1)',
      'data:text/html;base64,SGVsbG8=',
      'ftp://example.com/file',
      'file:///etc/passwd',
    ]) {
      expect(() => validateUrl(input)).toThrow(/Only http and https/);
    }
  });

  test('rejects URLs with embedded credentials', () => {
    expect(() => validateUrl('https://user:pass@example.com/')).toThrow(
      /embedded credentials/
    );
  });

  test('rejects URLs containing spaces', () => {
    expect(() => validateUrl('https://example.com/a b')).toThrow(/spaces/);
  });

  test('rejects URLs longer than 2048 characters', () => {
    const long = `https://example.com/${'a'.repeat(2048)}`;
    expect(() => validateUrl(long)).toThrow(/at most 2048/);
  });
});
