import { HttpError } from '../utils/http.js';

export function notFound(req, res, next) {
  next(new HttpError(404, `Not found: ${req.method} ${req.originalUrl}`));
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  let status = err.status || err.statusCode || 500;
  let message = err.message;

  switch (err.name) {
    case 'SequelizeUniqueConstraintError': {
      status = 409;
      const field = err.errors?.[0]?.path?.replace(/_/g, ' ');
      message = field ? `That ${field} is already in use` : 'A record with this value already exists';
      break;
    }
    case 'SequelizeValidationError':
      status = 400;
      message = err.errors.map((e) => e.message).join(', ');
      break;
    case 'SequelizeForeignKeyConstraintError':
      status = 409;
      message = 'This record is linked to existing orders or items, so it cannot be removed. Disable it instead.';
      break;
    case 'MulterError':
      status = 400;
      message = err.code === 'LIMIT_FILE_SIZE' ? 'Image must be 3 MB or smaller' : err.message;
      break;
    default:
      if (err.type === 'entity.parse.failed') {
        status = 400;
        message = 'Invalid request body';
      }
  }

  if (status >= 500) {
    console.error(err);
    message = 'Something went wrong on the server. Please try again.';
  }
  res.status(status).json({ error: message, ...(err.details ? { details: err.details } : {}) });
}
