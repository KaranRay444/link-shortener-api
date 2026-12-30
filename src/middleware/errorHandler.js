/**
 * One error shape for the whole API:
 *   { "error": { "code": "...", "message": "..." } }
 * Known errors carry their own status/code; anything else is a 500
 * with a generic message so internals never leak to clients.
 */
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  // Malformed JSON bodies arrive here from express.json().
  if (err.type === 'entity.parse.failed' || err instanceof SyntaxError) {
    return res.status(400).json({
      error: { code: 'validation_error', message: 'Request body must be valid JSON.' },
    });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({
      error: { code: 'payload_too_large', message: 'Request body is too large.' },
    });
  }
  if (err.status && err.code) {
    return res.status(err.status).json({
      error: { code: err.code, message: err.message },
    });
  }
  console.error('Unhandled error:', err);
  return res.status(500).json({
    error: { code: 'internal_error', message: 'Something went wrong. Please try again.' },
  });
}

function notFound(req, res) {
  res.status(404).json({
    error: { code: 'not_found', message: 'The requested resource was not found.' },
  });
}

module.exports = { errorHandler, notFound };
