import { logger } from './logger.js';

export class AppError extends Error {
  constructor(statusCode, message, code = 'APP_ERROR', details = undefined) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function notFoundHandler(req, res) {
  res.status(404).json({
    error: 'Not Found',
    code: 'NOT_FOUND',
    path: req.originalUrl,
  });
}

export function errorHandler(err, req, res, _next) {
  const reqLog = req.log || logger;

  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({
      error: 'Invalid JSON payload',
      code: 'INVALID_JSON',
    });
  }

  if (err instanceof AppError) {
    if (err.statusCode >= 500) {
      reqLog.error({ err, code: err.code }, err.message);
    } else {
      reqLog.warn({ code: err.code, statusCode: err.statusCode }, err.message);
    }
    return res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
      ...(err.details ? { details: err.details } : {}),
    });
  }

  reqLog.error({ err }, 'Unhandled request error');
  return res.status(500).json({
    error: 'Internal Server Error',
    code: 'INTERNAL_ERROR',
  });
}
