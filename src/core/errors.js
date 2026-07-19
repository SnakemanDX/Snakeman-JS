// core/errors.js
// Typed error classes so callers can branch on cause without parsing strings.

export class SupaBindError extends Error {
  constructor(message, cause) {
    super(message);
    this.name = this.constructor.name;
    if (cause) this.cause = cause;
  }
}

export class ConfigError extends SupaBindError {}
export class ApiError extends SupaBindError {
  /**
   * @param {string} message
   * @param {Object} [meta]
   * @param {number} [meta.status]
   * @param {string} [meta.endpoint]
   * @param {*}      [meta.body]
   */
  constructor(message, meta = {}) {
    super(message);
    this.status = meta.status;
    this.endpoint = meta.endpoint;
    this.body = meta.body;
  }
}
export class AuthError extends SupaBindError {}
export class ValidationError extends SupaBindError {}
