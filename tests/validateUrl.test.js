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

  test('rejects loopback, private and link-local destinations', () => {
    for (const input of [
      'http://localhost/admin',
      'http://app.localhost:3000/',
      'http://127.0.0.1/',
      'http://127.1.2.3/',
      'http://0x7f000001/', // hex spelling of 127.0.0.1
      'http://2130706433/', // decimal spelling of 127.0.0.1
      'http://10.0.0.5/',
      'http://172.16.0.1/',
      'http://172.31.255.255/',
      'http://192.168.1.1/router',
      'http://169.254.169.254/latest/meta-data/',
      'http://0.0.0.0/',
      'http://printer.local/',
      'http://service.internal/',
      'http://[::1]/',
      'http://[::ffff:127.0.0.1]/',
      'http://[fe80::1]/',
      'http://[fd00::1]/',
    ]) {
      expect(() => validateUrl(input)).toThrow(/local or private/);
    }
  });

  test('still accepts public addresses near the private ranges', () => {
    for (const input of [
      'http://172.15.0.1/',
      'http://172.32.0.1/',
      'http://192.167.1.1/',
      'http://8.8.8.8/',
      'http://[::ffff:8.8.8.8]/',
      'https://sub.example.co.in/page',
    ]) {
      expect(validateUrl(input)).toBeTruthy();
    }
  });

  test('rejects URLs longer than 2048 characters', () => {
    const long = `https://example.com/${'a'.repeat(2048)}`;
    expect(() => validateUrl(long)).toThrow(/at most 2048/);
  });
});
