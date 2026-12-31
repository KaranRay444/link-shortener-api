const MAX_URL_LENGTH = 2048;

class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ValidationError';
    this.code = 'validation_error';
    this.status = 400;
  }
}

/**
 * True for hosts that are not public destinations: loopback, private
 * and link-local addresses, and local-only names. A public shortener
 * must not mint links into someone's internal network — the redirect
 * would be followed from the visitor's browser, and such links are
 * also a classic way to disguise an internal address as a public one.
 *
 * The WHATWG URL parser has already normalized odd IPv4 spellings
 * (for example 0x7f000001 becomes 127.0.0.1), so dotted-quad checks
 * below see the canonical form. Hostnames are not resolved here:
 * DNS rebinding through a public name is out of scope for a redirect
 * service, which never fetches the destination itself.
 */
function isNonPublicHost(hostname) {
  const host = hostname.toLowerCase().replace(/\.$/, '');

  if (host === 'localhost' || host.endsWith('.localhost')) return true;
  if (host.endsWith('.local') || host.endsWith('.internal')) return true;

  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    return (
      a === 0 || // 0.0.0.0/8 "this host"
      a === 10 || // 10.0.0.0/8 private
      a === 127 || // 127.0.0.0/8 loopback
      (a === 169 && b === 254) || // 169.254.0.0/16 link-local
      (a === 172 && b >= 16 && b <= 31) || // 172.16.0.0/12 private
      (a === 192 && b === 168) // 192.168.0.0/16 private
    );
  }

  if (host.startsWith('[') && host.endsWith(']')) {
    const address = host.slice(1, -1);
    if (address === '::1' || address === '::') return true;
    // IPv4-mapped address; the URL parser normalizes ::ffff:127.0.0.1
    // to ::ffff:7f00:1, so decode the last two hextets back to IPv4.
    const mapped = address.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (mapped) {
      const high = parseInt(mapped[1], 16);
      const low = parseInt(mapped[2], 16);
      return isNonPublicHost(
        `${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`
      );
    }
    const firstHextet = parseInt(address.split(':')[0], 16);
    if (Number.isNaN(firstHextet)) return false;
    return (
      (firstHextet & 0xffc0) === 0xfe80 || // fe80::/10 link-local
      (firstHextet & 0xfe00) === 0xfc00 // fc00::/7 unique local
    );
  }

  return false;
}

/**
 * Validate a user-supplied destination URL and return its normalized
 * form. Only http and https destinations are accepted, URLs with
 * embedded credentials are rejected so a short link can never smuggle
 * a username/password pair to the destination, and non-public hosts
 * (loopback, private, link-local) cannot be shortened at all.
 */
function validateUrl(input) {
  if (typeof input !== 'string' || input.trim() === '') {
    throw new ValidationError('Field "url" is required and must be a non-empty string.');
  }

  const value = input.trim();
  if (value.length > MAX_URL_LENGTH) {
    throw new ValidationError(`URL must be at most ${MAX_URL_LENGTH} characters long.`);
  }
  if (/\s/.test(value)) {
    throw new ValidationError('URL must not contain spaces.');
  }

  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new ValidationError('URL is not valid. Include the scheme, for example https://example.com/page.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ValidationError('Only http and https URLs can be shortened.');
  }
  if (!parsed.hostname) {
    throw new ValidationError('URL must include a host name.');
  }
  if (parsed.username || parsed.password) {
    throw new ValidationError('URLs with embedded credentials cannot be shortened.');
  }
  if (isNonPublicHost(parsed.hostname)) {
    throw new ValidationError(
      'URLs pointing to a local or private network address cannot be shortened.'
    );
  }

  return parsed.href;
}

module.exports = { validateUrl, ValidationError, MAX_URL_LENGTH, isNonPublicHost };
