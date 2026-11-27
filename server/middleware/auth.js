import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { User } from '../models/index.js';
import { HttpError } from '../utils/http.js';

export const SESSION_RE = /^[A-Za-z0-9_-]{16,64}$/;

export function signToken(user) {
  return jwt.sign({ sub: user.id, role: user.role }, env.jwtSecret, { expiresIn: env.jwtExpiresIn });
}

/** Returns the active user for a staff JWT, or null. */
export async function userFromToken(token) {
  if (!token || typeof token !== 'string') return null;
  try {
    const payload = jwt.verify(token, env.jwtSecret);
    const user = await User.findByPk(payload.sub);
    return user && user.status === 'ACTIVE' ? user : null;
  } catch {
    return null;
  }
}

function bearer(req) {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7) : null;
}

export async function optionalAuth(req, res, next) {
  req.user = await userFromToken(bearer(req));
  next();
}

export async function requireAuth(req, res, next) {
  req.user = await userFromToken(bearer(req));
  if (!req.user) return next(new HttpError(401, 'Please log in again'));
  next();
}

export const requireRole =
  (...roles) =>
  (req, res, next) =>
    roles.includes(req.user?.role) ? next() : next(new HttpError(403, 'You do not have permission for this action'));

export const requireStaff = [requireAuth, requireRole('ADMIN', 'WAITER', 'COUNTER')];
/** Who may type in custom items with their own price. */
export const CAN_CUSTOM_PRICE = ['ADMIN', 'COUNTER'];
export const requireAdmin = [requireAuth, requireRole('ADMIN')];

/** Anonymous customer session id (random, generated on the customer's device). */
export function readSession(req) {
  const s = req.headers['x-customer-session'];
  return typeof s === 'string' && SESSION_RE.test(s) ? s : null;
}

export function requireSession(req, res, next) {
  req.sessionId = readSession(req);
  if (!req.sessionId) return next(new HttpError(400, 'Missing customer session. Please reload the page.'));
  next();
}
