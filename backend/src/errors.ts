export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'BUSINESS_RULE'
  | 'RATE_LIMITED'
  | 'INTERNAL'

const defaultHttpStatus: Record<ErrorCode, number> = {
  VALIDATION_ERROR: 400,
  NOT_FOUND: 404,
  CONFLICT: 409,
  BUSINESS_RULE: 422,
  RATE_LIMITED: 429,
  INTERNAL: 500,
}

export class AppError extends Error {
  readonly code: ErrorCode
  readonly httpStatus: number
  readonly details: unknown

  constructor(code: ErrorCode, message: string, details?: unknown, status?: number) {
    super(message)
    this.name = 'AppError'
    this.code = code
    this.httpStatus = status ?? defaultHttpStatus[code]
    this.details = details
  }
}

// pg errors carry a 5-digit SQLSTATE; our own RPCs use the PT4xx style codes.
// AppError also has a string `code`, so it is excluded first or it would be remapped.
const SQLSTATE = /^\d{5}$|^PT\d{3}$/

export function isPgError(error: unknown): error is Error & { code: string } {
  if (error instanceof AppError) return false
  if (typeof error !== 'object' || error === null) return false
  const code = (error as { code?: unknown }).code
  return typeof code === 'string' && SQLSTATE.test(code)
}
