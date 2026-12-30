const { ValidationError } = require('./validateUrl');

// Custom aliases share the code namespace with generated codes, so they
// follow a URL-safe pattern and cannot shadow the API's own routes.
const ALIAS_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{2,31}$/;
const RESERVED_ALIASES = new Set(['api', 'health', 'admin', 'login', 'favicon']);
const MAX_EXPIRY_MS = 5 * 365 * 24 * 60 * 60 * 1000;

function validateAlias(input) {
  if (input === undefined || input === null) return null;
  if (typeof input !== 'string' || !ALIAS_PATTERN.test(input.trim())) {
    throw new ValidationError(
      'Field "alias" must be 3-32 characters: letters, digits, hyphens or underscores, starting with a letter or digit.'
    );
  }
  const alias = input.trim();
  if (RESERVED_ALIASES.has(alias.toLowerCase())) {
    throw new ValidationError(`Alias "${alias}" is reserved and cannot be used.`);
  }
  return alias;
}

/**
 * Parse an optional expiry. Accepts an ISO 8601 timestamp in
 * `expires_at`; it must be in the future and at most five years out,
 * so a typo cannot create a link that is already dead or effectively
 * permanent by accident.
 */
function parseExpiresAt(input, now = new Date()) {
  if (input === undefined || input === null) return null;
  if (typeof input !== 'string' || input.trim() === '') {
    throw new ValidationError('Field "expires_at" must be an ISO 8601 timestamp.');
  }
  const expiresAt = new Date(input.trim());
  if (Number.isNaN(expiresAt.getTime())) {
    throw new ValidationError('Field "expires_at" must be an ISO 8601 timestamp.');
  }
  if (expiresAt.getTime() <= now.getTime()) {
    throw new ValidationError('Field "expires_at" must be in the future.');
  }
  if (expiresAt.getTime() - now.getTime() > MAX_EXPIRY_MS) {
    throw new ValidationError('Field "expires_at" must be at most five years from now.');
  }
  return expiresAt;
}

function isExpired(link, now = new Date()) {
  return Boolean(link.expiresAt) && new Date(link.expiresAt).getTime() <= now.getTime();
}

module.exports = { validateAlias, parseExpiresAt, isExpired, ALIAS_PATTERN, RESERVED_ALIASES };
