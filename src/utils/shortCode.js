const crypto = require('crypto');

// Base62: digits, lower-case and upper-case letters. Codes stay short,
// URL-safe and easy to read out loud.
const ALPHABET =
  '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
const DEFAULT_LENGTH = 7;

/**
 * Generate a random short code.
 *
 * Uses crypto.randomInt, which is uniform over the alphabet (no modulo
 * bias), so every code of a given length is equally likely. With 7
 * characters there are 62^7 (about 3.5 trillion) possible codes;
 * collisions are handled by the caller retrying on a unique-constraint
 * conflict rather than by checking first.
 */
function generateShortCode(length = DEFAULT_LENGTH) {
  if (!Number.isInteger(length) || length < 4 || length > 32) {
    throw new RangeError('Short code length must be an integer between 4 and 32.');
  }
  let code = '';
  for (let i = 0; i < length; i += 1) {
    code += ALPHABET[crypto.randomInt(ALPHABET.length)];
  }
  return code;
}

// Lookup accepts generated codes and custom aliases alike.
const CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{2,31}$/;

function isValidCode(code) {
  return typeof code === 'string' && CODE_PATTERN.test(code);
}

module.exports = { generateShortCode, isValidCode, ALPHABET, DEFAULT_LENGTH };
