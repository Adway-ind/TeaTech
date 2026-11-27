import { HttpError } from './http.js';

// Each validator returns `undefined` when the field was not sent (so partial
// updates leave it alone), `null` when it was sent empty, or the clean value.

const isEmpty = (v) => v === null || v === '';

export function str(value, field, { required = false, min = 0, max = 255, trim = true, pattern, patternMessage } = {}) {
  if (value === undefined) {
    if (required) throw new HttpError(400, `${field} is required`);
    return undefined;
  }
  if (isEmpty(value)) {
    if (required) throw new HttpError(400, `${field} is required`);
    return null;
  }
  if (typeof value !== 'string' && typeof value !== 'number') throw new HttpError(400, `${field} must be text`);
  const v = trim ? String(value).trim() : String(value);
  if (!v) {
    if (required) throw new HttpError(400, `${field} is required`);
    return null;
  }
  if (v.length < min) throw new HttpError(400, `${field} must be at least ${min} characters`);
  if (v.length > max) throw new HttpError(400, `${field} must be at most ${max} characters`);
  if (pattern && !pattern.test(v)) throw new HttpError(400, patternMessage || `${field} is not valid`);
  return v;
}

export function int(value, field, { required = false, min = -Infinity, max = Infinity } = {}) {
  if (value === undefined || isEmpty(value)) {
    if (required) throw new HttpError(400, `${field} is required`);
    return value === undefined ? undefined : null;
  }
  const n = Number(value);
  if (!Number.isInteger(n)) throw new HttpError(400, `${field} must be a whole number`);
  if (n < min || n > max) throw new HttpError(400, `${field} must be between ${min} and ${max}`);
  return n;
}

export function num(value, field, { required = false, min = -Infinity, max = Infinity } = {}) {
  if (value === undefined || isEmpty(value)) {
    if (required) throw new HttpError(400, `${field} is required`);
    return value === undefined ? undefined : null;
  }
  const n = Number(value);
  if (!Number.isFinite(n)) throw new HttpError(400, `${field} must be a number`);
  if (n < min || n > max) throw new HttpError(400, `${field} must be between ${min} and ${max}`);
  return Math.round(n * 100) / 100;
}

export function oneOf(value, field, options, { required = false } = {}) {
  if (value === undefined || isEmpty(value)) {
    if (required) throw new HttpError(400, `${field} is required`);
    return undefined;
  }
  if (!options.includes(value)) throw new HttpError(400, `${field} must be one of: ${options.join(', ')}`);
  return value;
}

export function bool(value, field) {
  if (value === undefined) return undefined;
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw new HttpError(400, `${field} must be true or false`);
}

/** Uploaded image path (/uploads/...) or an http(s) URL. */
export function imageUrl(value, field = 'Image') {
  return str(value, field, {
    max: 500,
    pattern: /^(\/uploads\/[\w.-]+|https?:\/\/[^\s"'<>]+)$/,
    patternMessage: `${field} must be an uploaded image or an http(s) link`,
  });
}

export function idParam(value) {
  return int(value, 'Id', { required: true, min: 1 });
}
