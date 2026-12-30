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
 * Validate a user-supplied destination URL and return its normalized
 * form. Only http and https destinations are accepted, and URLs with
 * embedded credentials are rejected so a short link can never smuggle
 * a username/password pair to the destination.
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

  return parsed.href;
}

module.exports = { validateUrl, ValidationError, MAX_URL_LENGTH };
