export class HttpError extends Error {
  // options: { cause, extra } - extra fields are added to the JSON error object.
  constructor(status, code, message, { extra, ...options } = {}) {
    super(message, options);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export function invalidInput(message) {
  return new HttpError(400, 'INVALID_INPUT', message);
}

export function notFound(code, message) {
  return new HttpError(404, code, message);
}
