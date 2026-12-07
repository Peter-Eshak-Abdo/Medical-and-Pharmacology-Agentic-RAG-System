// Application error type and the canonical error-code table (docs/04 §1).
export const ERROR_STATUS = Object.freeze({
  VALIDATION_ERROR: 400,
  UNSUPPORTED_FILE_TYPE: 400,
  EMPTY_DOCUMENT: 400,
  INVALID_JSON: 400,
  NOT_FOUND: 404,
  DRUG_NOT_FOUND: 404,
  FILE_TOO_LARGE: 413,
  RATE_LIMITED: 429,
  UPSTREAM_ERROR: 502,
  SERVICE_NOT_CONFIGURED: 503,
  INTERNAL_ERROR: 500,
});

export class AppError extends Error {
  constructor(code, message, { status, details, cause } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = 'AppError';
    this.code = code;
    this.status = status ?? ERROR_STATUS[code] ?? 500;
    if (details) this.details = details;
  }
}

export function zodDetails(zodError) {
  return zodError.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
}
